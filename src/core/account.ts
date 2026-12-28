export const ACCOUNT_PATH = "account.json";

/** Template repo "Use this template" link (updated in task 037 when the template repo is created). */
export const TEMPLATE_REPO_URL =
  "https://github.com/gosha-nguyen-999/notes-template/generate";

export interface RepoRef {
  owner: string;
  repo: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

function isValidOwner(owner: string): boolean {
  return OWNER_RE.test(owner);
}

function isValidRepo(repo: string): boolean {
  if (!REPO_RE.test(repo)) return false;
  if (repo === "." || repo === "..") return false;
  return true;
}

/**
 * Accepts owner/repo, https://github.com/owner/repo(.git), github.com/…,
 * git@github.com:owner/repo.git; validates GitHub's owner and repo name rules.
 */
export function parseRepoInput(text: string): RepoRef | null {
  let s = text.trim();
  if (!s) return null;

  // SSH URL: git@github.com:owner/repo(.git)
  const sshMatch = /^git@github\.com:(.+)$/i.exec(s);
  if (sshMatch) {
    s = sshMatch[1];
  } else if (/^https?:\/\//i.test(s)) {
    let url: URL;
    try {
      url = new URL(s);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      return null;
    }
    s = url.pathname;
  } else if (/^(?:www\.)?github\.com\//i.test(s)) {
    s = s.replace(/^(?:www\.)?github\.com\//i, "");
    s = s.split(/[?#]/, 1)[0];
  } else if (s.includes("://") || s.includes("@")) {
    return null;
  }

  // Strip query/hash if any remained (e.g. git@ or bare input)
  s = s.split(/[?#]/, 1)[0];
  s = s.replace(/^\/+|\/+$/g, "");

  const parts = s.split("/");
  if (parts.length !== 2) return null;

  const owner = parts[0];
  let repo = parts[1];
  if (repo.toLowerCase().endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  if (!isValidOwner(owner) || !isValidRepo(repo)) {
    return null;
  }

  return { owner, repo };
}

export type TokenKind = "fine-grained" | "classic" | "invalid";

/** Only fine-grained tokens (`github_pat_...`) are accepted. */
export function tokenKind(text: string): TokenKind {
  const s = text.trim();
  if (!s) return "invalid";
  if (/^github_pat_[A-Za-z0-9_]{40,}$/.test(s)) {
    return "fine-grained";
  }
  if (/^gh[po]_[A-Za-z0-9_]{30,}$/.test(s)) {
    return "classic";
  }
  return "invalid";
}

/**
 * https://github.com/settings/personal-access-tokens/new?name=…&description=…&target_name=owner&expires_in=365&contents=write
 */
export function tokenCreationUrl(ref: RepoRef, deviceName: string): string {
  const cleanDevice = deviceName.trim() || "Device";
  const name = `Notes Editor \u2013 ${cleanDevice}`.slice(0, 40).trimEnd();
  const url = new URL(
    "https://github.com/settings/personal-access-tokens/new",
  );
  url.searchParams.set("name", name);
  url.searchParams.set(
    "description",
    `Notes Editor sync for ${ref.owner}/${ref.repo}`,
  );
  url.searchParams.set("target_name", ref.owner);
  url.searchParams.set("expires_in", "365");
  url.searchParams.set("contents", "write");
  return url.toString();
}

export type AccessResult =
  | { ok: true; defaultBranch: string; isEmpty: boolean }
  | {
      ok: false;
      reason:
        | "bad-token"
        | "not-found"
        | "read-only"
        | "rate-limited"
        | "offline"
        | "error";
      message: string;
    };

export interface RepoResponse {
  status: number;
  body?: {
    default_branch?: unknown;
    permissions?: { push?: unknown } | null;
    size?: unknown;
  } | null;
  rateLimitRemaining?: number | null;
}

/** Reads GET /repos/{owner}/{repo}; null response = offline. */
export function interpretRepoResponse(r: RepoResponse | null): AccessResult {
  if (r === null) {
    return {
      ok: false,
      reason: "offline",
      message:
        "Couldn't reach GitHub. Check your internet connection and try again.",
    };
  }

  if (r.status === 200) {
    const body = r.body;
    const canPush = body?.permissions?.push === true;
    if (!canPush) {
      return {
        ok: false,
        reason: "read-only",
        message:
          "This token only has read access. Set Contents permission to Read and write on GitHub.",
      };
    }
    const rawBranch =
      typeof body?.default_branch === "string" ? body.default_branch : "";
    const defaultBranch = isValidBranch(rawBranch) ? rawBranch : "main";
    const isEmpty = body?.size === 0;
    return { ok: true, defaultBranch, isEmpty };
  }

  if (r.status === 401) {
    return {
      ok: false,
      reason: "bad-token",
      message:
        "GitHub rejected this token. Check that you copied all of it and that it hasn't expired.",
    };
  }

  if (r.status === 403) {
    if (r.rateLimitRemaining === 0) {
      return {
        ok: false,
        reason: "rate-limited",
        message:
          "GitHub's API rate limit was reached. Wait a few minutes and try again.",
      };
    }
    return {
      ok: false,
      reason: "not-found",
      message:
        "Couldn't access that repository. Check the name and that this token is allowed to reach it.",
    };
  }

  if (r.status === 404) {
    return {
      ok: false,
      reason: "not-found",
      message:
        "Repository not found, or this token doesn't have access to it.",
    };
  }

  return {
    ok: false,
    reason: "error",
    message: `GitHub returned an unexpected error (HTTP ${r.status}). Please try again.`,
  };
}

export type Account =
  | { version: 1; mode: "device"; deviceName: string; deviceId?: string }
  | { version: 1; mode: "demo"; deviceName: string; deviceId?: string }
  | {
      version: 1;
      mode: "github";
      deviceName: string;
      deviceId?: string;
      owner: string;
      repo: string;
      branch: string;
    }
  | {
      version: 1;
      mode: "google";
      deviceName: string;
      deviceId?: string;
      email: string;
      rootFolderId: string;
      rootFolderName: string;
    };

const DEVICE_ID_RE = /^[a-z0-9]{12}$/;

/** Follows git's branch ref-name rules (`git check-ref-format`). */
export function isValidBranch(b: string): boolean {
  if (!b || b === "@") return false;
  if (b.startsWith("/") || b.endsWith("/") || b.startsWith(".") || b.endsWith(".")) {
    return false;
  }
  if (b.includes("..") || b.includes("//") || b.includes("@{")) {
    return false;
  }
  // Reject control chars, spaces, DEL, and git forbidden punctuation
  if (/[\x00-\x20\x7f~^:?*[\\]/.test(b)) {
    return false;
  }
  for (const seg of b.split("/")) {
    if (!seg || seg.startsWith(".") || seg.endsWith(".") || seg.endsWith(".lock")) {
      return false;
    }
  }
  return true;
}

export function accountKey(owner: string, repo: string): string {
  return `github:${owner}/${repo}`;
}

export function googleAccountKey(email: string): string {
  return `google:${email.trim().toLowerCase()}`;
}

export function parseAccount(text: string | null): Account | null {
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1) return null;

  if (typeof obj.deviceName !== "string") return null;
  const deviceName = obj.deviceName.trim();
  if (!deviceName) return null;

  const deviceId =
    typeof obj.deviceId === "string" && DEVICE_ID_RE.test(obj.deviceId)
      ? obj.deviceId
      : undefined;

  if (obj.mode === "device" || obj.mode === "demo") {
    return deviceId
      ? { version: 1, mode: obj.mode, deviceName, deviceId }
      : { version: 1, mode: obj.mode, deviceName };
  }

  if (obj.mode === "github") {
    if (
      typeof obj.owner !== "string" ||
      typeof obj.repo !== "string" ||
      typeof obj.branch !== "string"
    ) {
      return null;
    }
    if (!isValidOwner(obj.owner) || !isValidRepo(obj.repo)) {
      return null;
    }
    if (!isValidBranch(obj.branch)) {
      return null;
    }
    return deviceId
      ? {
          version: 1,
          mode: "github",
          deviceName,
          deviceId,
          owner: obj.owner,
          repo: obj.repo,
          branch: obj.branch,
        }
      : {
          version: 1,
          mode: "github",
          deviceName,
          owner: obj.owner,
          repo: obj.repo,
          branch: obj.branch,
        };
  }

  if (obj.mode === "google") {
    if (
      typeof obj.email !== "string" ||
      typeof obj.rootFolderId !== "string" ||
      typeof obj.rootFolderName !== "string"
    ) {
      return null;
    }
    const email = obj.email.trim();
    const rootFolderId = obj.rootFolderId.trim();
    const rootFolderName = obj.rootFolderName.trim();
    if (
      !email ||
      !email.includes("@") ||
      /\s/.test(email) ||
      !rootFolderId ||
      /\s/.test(rootFolderId) ||
      !rootFolderName
    ) {
      return null;
    }
    return deviceId
      ? {
          version: 1,
          mode: "google",
          deviceName,
          deviceId,
          email,
          rootFolderId,
          rootFolderName,
        }
      : {
          version: 1,
          mode: "google",
          deviceName,
          email,
          rootFolderId,
          rootFolderName,
        };
  }

  return null;
}

export function serializeAccount(a: Account): string {
  if (a.mode === "device" || a.mode === "demo") {
    const out: Record<string, unknown> = {
      version: 1,
      mode: a.mode,
      deviceName: a.deviceName,
    };
    if (a.deviceId) {
      out.deviceId = a.deviceId;
    }
    return JSON.stringify(out, null, 2) + "\n";
  }
  if (a.mode === "google") {
    const out: Record<string, unknown> = {
      version: 1,
      mode: "google",
      deviceName: a.deviceName,
    };
    if (a.deviceId) {
      out.deviceId = a.deviceId;
    }
    out.email = a.email;
    out.rootFolderId = a.rootFolderId;
    out.rootFolderName = a.rootFolderName;
    return JSON.stringify(out, null, 2) + "\n";
  }
  const out: Record<string, unknown> = {
    version: 1,
    mode: "github",
    deviceName: a.deviceName,
  };
  if (a.deviceId) {
    out.deviceId = a.deviceId;
  }
  out.owner = a.owner;
  out.repo = a.repo;
  out.branch = a.branch;
  return JSON.stringify(out, null, 2) + "\n";
}

export function defaultDeviceName(
  platform: "windows" | "android",
  hostname: string | null,
): string {
  const clean = (hostname ?? "").trim();
  if (clean) {
    return clean.slice(0, 40);
  }
  return platform === "windows" ? "Windows PC" : "Android phone";
}
