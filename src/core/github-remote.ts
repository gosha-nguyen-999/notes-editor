import {
  parseCommitList,
  type PageHistorySource,
  type PageRevision,
} from "./page-history";
import type { ShaMap } from "./sync-plan";
import {
  RemoteError,
  type Remote,
  type RemoteHead,
  type TreeChange,
} from "./sync-run";

export interface GitHubRemoteOptions {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  fetch?: typeof fetch;
}

const API_BASE = "https://api.github.com";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

export function encodeBase64Bytes(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function decodeBase64Bytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeBase64Utf8(text: string): string {
  return encodeBase64Bytes(encoder.encode(text));
}

export function decodeBase64Utf8(base64: string): string {
  return decoder.decode(decodeBase64Bytes(base64));
}

function encodeSegments(path: string): string {
  return path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export class GitHubRemote implements Remote, PageHistorySource {
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: GitHubRemoteOptions) {
    this.owner = opts.owner;
    this.repo = opts.repo;
    this.branch = opts.branch;
    this.token = opts.token;
    this.fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private repoUrl(suffix: string): string {
    return `${API_BASE}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${suffix}`;
  }

  private async request(
    suffix: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    let bodyStr: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyStr = JSON.stringify(init.body);
    }

    try {
      return await this.fetchFn(this.repoUrl(suffix), {
        method: init.method ?? "GET",
        headers,
        body: bodyStr,
        cache: "no-store",
      });
    } catch {
      throw new RemoteError(
        "offline",
        "Couldn't reach GitHub. Check your internet connection.",
      );
    }
  }

  private async throwForStatus(res: Response): Promise<never> {
    if (res.status === 401) {
      throw new RemoteError(
        "auth",
        "GitHub didn't accept the token. Update it in the account menu.",
      );
    }
    const remaining = res.headers.get("x-ratelimit-remaining");
    if (
      res.status === 429 ||
      (res.status === 403 && remaining !== null && remaining.trim() === "0")
    ) {
      throw new RemoteError(
        "rate-limited",
        "GitHub's API rate limit was reached. Wait a few minutes and try again.",
      );
    }
    let detail = "";
    try {
      const raw = (await res.text()).trim();
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { message?: unknown };
          if (typeof parsed.message === "string" && parsed.message.trim()) {
            detail = parsed.message.trim();
          }
        } catch {
          detail = raw
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 160);
        }
      }
    } catch {
      // ignore body read errors
    }
    throw new RemoteError(
      "other",
      detail
        ? `GitHub returned an error (HTTP ${res.status}): ${detail}`
        : `GitHub returned an error (HTTP ${res.status}).`,
    );
  }

  async getHead(): Promise<RemoteHead | null> {
    const refRes = await this.request(
      `/git/ref/heads/${encodeSegments(this.branch)}`,
    );
    if (refRes.status === 409) {
      return null;
    }
    if (refRes.status === 404) {
      throw new RemoteError(
        "not-found",
        `Branch "${this.branch}" not found.`,
      );
    }
    if (!refRes.ok) {
      await this.throwForStatus(refRes);
    }

    const refData = (await refRes.json()) as {
      object?: { sha?: string };
    };
    const commitSha = refData.object?.sha;
    if (!commitSha) {
      throw new RemoteError("other", "Invalid ref response from GitHub.");
    }

    const commitRes = await this.request(
      `/git/commits/${encodeURIComponent(commitSha)}`,
    );
    if (!commitRes.ok) {
      await this.throwForStatus(commitRes);
    }

    const commitData = (await commitRes.json()) as {
      tree?: { sha?: string };
    };
    const treeSha = commitData.tree?.sha;
    if (!treeSha) {
      throw new RemoteError("other", "Invalid commit response from GitHub.");
    }

    return { commit: commitSha, tree: treeSha };
  }

  async getFiles(tree: string): Promise<ShaMap> {
    const res = await this.request(
      `/git/trees/${encodeURIComponent(tree)}?recursive=1`,
    );
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as {
      truncated?: boolean;
      tree?: Array<{ path?: string; type?: string; sha?: string }>;
    };
    if (data.truncated) {
      throw new RemoteError("other", "The repo is too large to sync.");
    }

    const files: ShaMap = {};
    for (const entry of data.tree ?? []) {
      if (
        entry.type === "blob" &&
        typeof entry.path === "string" &&
        typeof entry.sha === "string"
      ) {
        files[entry.path] = entry.sha;
      }
    }
    return files;
  }

  async getBlob(sha: string): Promise<string> {
    const res = await this.request(`/git/blobs/${encodeURIComponent(sha)}`);
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as {
      content?: string;
      encoding?: string;
    };
    if (typeof data.content !== "string") {
      throw new RemoteError("other", "Invalid blob response from GitHub.");
    }
    if (data.encoding === "utf-8") {
      return data.content;
    }
    return decodeBase64Utf8(data.content);
  }

  async getBlobs(
    shas: readonly string[],
    batchSize: number = 80,
  ): Promise<Record<string, string>> {
    const unique = Array.from(new Set(shas));
    if (unique.length === 0) return {};

    const result: Record<string, string> = {};
    const validOids: string[] = [];
    const fallbackOids: string[] = [];
    for (const sha of unique) {
      if (/^[0-9a-f]{40}$/i.test(sha)) {
        validOids.push(sha);
      } else {
        fallbackOids.push(sha);
      }
    }

    const size = Math.max(1, Math.floor(batchSize));
    const chunks: string[][] = [];
    for (let i = 0; i < validOids.length; i += size) {
      chunks.push(validOids.slice(i, i + size));
    }

    for (const chunk of chunks) {
      const fields = chunk
        .map((oid, idx) => `b${idx}: object(oid: "${oid}") { ... on Blob { text } }`)
        .join("\n");
      const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      };
      let res: Response;
      try {
        res = await this.fetchFn(`${API_BASE}/graphql`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            query,
            variables: { owner: this.owner, name: this.repo },
          }),
          cache: "no-store",
        });
      } catch {
        throw new RemoteError(
          "offline",
          "Couldn't reach GitHub. Check your internet connection.",
        );
      }
      if (!res.ok) {
        await this.throwForStatus(res);
      }

      const payload = (await res.json()) as {
        data?: { repository?: Record<string, { text?: string | null } | null> | null };
        errors?: Array<{ message?: string }>;
      };
      const repoData = payload.data?.repository;
      if (!repoData) {
        const msg = payload.errors?.[0]?.message;
        throw new RemoteError(
          "other",
          msg
            ? `GitHub GraphQL error: ${msg}`
            : "Invalid GraphQL response from GitHub.",
        );
      }

      for (let idx = 0; idx < chunk.length; idx++) {
        const oid = chunk[idx];
        const entry = repoData[`b${idx}`];
        if (entry && typeof entry.text === "string") {
          result[oid] = entry.text;
        } else {
          fallbackOids.push(oid);
        }
      }
    }

    for (const sha of fallbackOids) {
      result[sha] = await this.getBlob(sha);
    }

    return result;
  }

  async getBlobBytes(sha: string): Promise<Uint8Array> {
    const res = await this.request(`/git/blobs/${encodeURIComponent(sha)}`);
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as {
      content?: string;
      encoding?: string;
    };
    if (typeof data.content !== "string") {
      throw new RemoteError("other", "Invalid blob response from GitHub.");
    }
    if (data.encoding === "utf-8") {
      return encoder.encode(data.content);
    }
    return decodeBase64Bytes(data.content);
  }

  async createBlob(text: string): Promise<string> {
    const res = await this.request("/git/blobs", {
      method: "POST",
      body: { content: text, encoding: "utf-8" },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as { sha?: string };
    if (!data.sha) {
      throw new RemoteError("other", "Invalid blob creation response.");
    }
    return data.sha;
  }

  async createBlobBytes(bytes: Uint8Array): Promise<string> {
    const res = await this.request("/git/blobs", {
      method: "POST",
      body: { content: encodeBase64Bytes(bytes), encoding: "base64" },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as { sha?: string };
    if (!data.sha) {
      throw new RemoteError("other", "Invalid blob creation response.");
    }
    return data.sha;
  }

  async createTree(baseTree: string, changes: TreeChange[]): Promise<string> {
    const res = await this.request("/git/trees", {
      method: "POST",
      body: {
        base_tree: baseTree,
        tree: changes.map((c) => ({
          path: c.path,
          mode: "100644",
          type: "blob",
          sha: c.sha,
        })),
      },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as { sha?: string };
    if (!data.sha) {
      throw new RemoteError("other", "Invalid tree creation response.");
    }
    return data.sha;
  }

  async createCommit(
    message: string,
    tree: string,
    parent: string,
  ): Promise<string> {
    const res = await this.request("/git/commits", {
      method: "POST",
      body: { message, tree, parents: [parent] },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }

    const data = (await res.json()) as { sha?: string };
    if (!data.sha) {
      throw new RemoteError("other", "Invalid commit creation response.");
    }
    return data.sha;
  }

  async updateRef(commit: string, _expected: string): Promise<boolean> {
    const res = await this.request(
      `/git/refs/heads/${encodeSegments(this.branch)}`,
      {
        method: "PATCH",
        body: { sha: commit, force: false },
      },
    );
    if (res.status === 422) {
      return false;
    }
    if (!res.ok) {
      await this.throwForStatus(res);
    }
    return true;
  }

  async createFirstFile(
    path: string,
    text: string,
    message: string,
  ): Promise<void> {
    const res = await this.request(`/contents/${encodeSegments(path)}`, {
      method: "PUT",
      body: {
        message,
        content: encodeBase64Utf8(text),
        branch: this.branch,
      },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }
  }

  async createFirstFileBytes(
    path: string,
    bytes: Uint8Array,
    message: string,
  ): Promise<void> {
    const res = await this.request(`/contents/${encodeSegments(path)}`, {
      method: "PUT",
      body: {
        message,
        content: encodeBase64Bytes(bytes),
        branch: this.branch,
      },
    });
    if (!res.ok) {
      await this.throwForStatus(res);
    }
  }

  async listRevisions(
    repoPath: string,
    limit: number = 30,
  ): Promise<PageRevision[]> {
    const safeLimit = Number.isFinite(limit) ? limit : 30;
    const clamped = Math.min(100, Math.max(1, Math.floor(safeLimit)));
    const res = await this.request(
      `/commits?sha=${encodeURIComponent(this.branch)}&path=${encodeURIComponent(repoPath)}&per_page=${clamped}`,
    );
    if (res.status === 404 || res.status === 409) {
      return [];
    }
    if (!res.ok) {
      await this.throwForStatus(res);
    }
    return parseCommitList(await res.json());
  }

  async readRevision(
    repoPath: string,
    revisionId: string,
  ): Promise<string | null> {
    const res = await this.request(
      `/contents/${encodeSegments(repoPath)}?ref=${encodeURIComponent(revisionId)}`,
    );
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      await this.throwForStatus(res);
    }
    const data = (await res.json()) as {
      content?: string;
      encoding?: string;
      sha?: string;
    };
    if (
      data.encoding === "base64" &&
      typeof data.content === "string" &&
      data.content.length > 0
    ) {
      return decodeBase64Utf8(data.content);
    }
    if (typeof data.sha === "string" && data.sha.length > 0) {
      return await this.getBlob(data.sha);
    }
    return "";
  }
}
