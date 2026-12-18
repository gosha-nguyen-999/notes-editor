import { describe, expect, it } from "vitest";
import { gitBlobSha, type ShaMap } from "../src/core/sync-plan";
import type { Remote, RemoteHead, TreeChange } from "../src/core/sync-run";
import {
  GitHubNotesBackend,
  NotesBackendError,
  validateNotePath,
} from "../mcp-server/notes-backend";
import {
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  constantTimeEqual,
  createMcpHandler,
} from "../mcp-server/mcp-handler";

class FakeGitHubRemote implements Remote {
  blobs = new Map<string, string>();
  trees = new Map<string, ShaMap>();
  headCommit: string | null = null;
  headTree: string | null = null;
  lastMessage = "";
  private seq = 0;

  async seed(files: Record<string, string>): Promise<void> {
    const map: ShaMap = {};
    for (const [path, text] of Object.entries(files)) {
      const sha = await gitBlobSha(text);
      this.blobs.set(sha, text);
      map[path] = sha;
    }
    const treeId = `tree-${++this.seq}`;
    const commitId = `commit-${++this.seq}`;
    this.trees.set(treeId, map);
    this.headTree = treeId;
    this.headCommit = commitId;
  }

  currentFiles(): ShaMap {
    return this.headTree ? { ...(this.trees.get(this.headTree) ?? {}) } : {};
  }

  async getHead(): Promise<RemoteHead | null> {
    if (!this.headCommit || !this.headTree) return null;
    return { commit: this.headCommit, tree: this.headTree };
  }

  async getFiles(tree: string): Promise<ShaMap> {
    return { ...(this.trees.get(tree) ?? {}) };
  }

  async getBlob(sha: string): Promise<string> {
    const text = this.blobs.get(sha);
    if (text === undefined) throw new Error(`Missing blob ${sha}`);
    return text;
  }

  async createBlob(text: string): Promise<string> {
    const sha = await gitBlobSha(text);
    this.blobs.set(sha, text);
    return sha;
  }

  async createTree(baseTree: string, changes: TreeChange[]): Promise<string> {
    const next: ShaMap = { ...(this.trees.get(baseTree) ?? {}) };
    for (const ch of changes) {
      if (ch.sha === null) {
        delete next[ch.path];
      } else {
        next[ch.path] = ch.sha;
      }
    }
    const id = `tree-${++this.seq}`;
    this.trees.set(id, next);
    return id;
  }

  async createCommit(
    message: string,
    tree: string,
    _parent: string,
  ): Promise<string> {
    this.lastMessage = message;
    const id = `commit-${++this.seq}`;
    this.pendingTree = tree;
    this.pendingCommit = id;
    return id;
  }

  private pendingTree: string | null = null;
  private pendingCommit: string | null = null;

  async updateRef(commit: string, expected: string): Promise<boolean> {
    if (this.headCommit !== expected) return false;
    this.headCommit = commit;
    if (this.pendingCommit === commit && this.pendingTree) {
      this.headTree = this.pendingTree;
    }
    return true;
  }

  async createFirstFile(
    path: string,
    text: string,
    message: string,
  ): Promise<void> {
    this.lastMessage = message;
    await this.seed({ [path]: text });
  }
}

describe("validateNotePath sandboxing", () => {
  it("accepts clean note paths and rejects traversal or hidden system folders", () => {
    expect(validateNotePath("Work/Plan.md")).toBe("Work/Plan");
    expect(validateNotePath("  /Work\\Week 2/  ")).toBe("Work/Week 2");

    for (const bad of [
      "",
      "   ",
      "../secret",
      "Work/../Other",
      ".notes-editor/settings.json",
      ".trash/item/Note",
      ".git/config",
      "Work/.assets/pic.png",
    ]) {
      expect(() => validateNotePath(bad)).toThrow(NotesBackendError);
    }
  });
});

describe("GitHubNotesBackend — read, search, write, move, and trash", () => {
  it("lists nested pages, searches accent-free with clean snippets, reads backlinks, and lists favorites", async () => {
    const remote = new FakeGitHubRemote();
    await remote.seed({
      "Home.md": "# Home\nSee [[Work/Kế hoạch]] and [Spec](https://example.com/spec).\n",
      "Work.md": "# Work\n",
      "Work/Kế hoạch.md": "# Kế hoạch\n- [ ] Ship MCP\n",
      "Work/Week 2.md": "Week 2 notes\n",
      "Work/Week 10.md": "Week 10 notes\n",
      ".notes-editor/favorites.json": JSON.stringify({
        version: 1,
        paths: ["Work/Kế hoạch", "Deleted/Missing"],
      }),
      ".trash/old-0/.item.json": "{}",
      ".trash/old-0/Old.md": "trashed",
    });

    const backend = new GitHubNotesBackend(remote);

    const tree = await backend.listPages();
    expect(tree.map((n) => n.name)).toEqual(["Home", "Work"]);
    expect(tree[1].children.map((n) => n.name)).toEqual([
      "Kế hoạch",
      "Week 2",
      "Week 10",
    ]);

    expect(await backend.listFavorites()).toEqual(["Work/Kế hoạch"]);

    // Accent-free search + clean snippets
    const hits = await backend.searchNotes("ke hoach");
    expect(hits.map((h) => h.path)).toContain("Work/Kế hoạch");
    const specHits = await backend.searchNotes("Spec");
    expect(specHits[0].snippets[0].text).not.toContain("https://example.com");

    // readPage returns content, sha, subPages, and backlinks
    const page = await backend.readPage("Work/Kế hoạch");
    expect(page.path).toBe("Work/Kế hoạch");
    expect(page.sha).toBeTruthy();
    expect(page.backlinks).toEqual(["Home"]);

    const work = await backend.readPage("Work");
    expect(work.subPages).toEqual(["Work/Kế hoạch", "Work/Week 2", "Work/Week 10"]);
  });

  it("creates, appends/replaces with expectedSha conflict protection, moves with link rewrites, and trashes safely", async () => {
    const remote = new FakeGitHubRemote();
    await remote.seed({
      "Home.md": "Link to [[Work/Old]] and [[Work/Old/Sub]].\n",
      "Work.md": "# Work\n",
      "Work/Old.md": "# Old\n",
      "Work/Old/Sub.md": "# Sub\n",
      "Work/Old/.assets/pic.png": "PNGDATA",
      ".notes-editor/favorites.json": JSON.stringify({
        version: 1,
        paths: ["Work/Old", "Home"],
      }),
    });

    const fixedNow = () => new Date("2026-12-17T03:00:00.000Z");
    const backend = new GitHubNotesBackend(remote, fixedNow);

    // 1. Create page + reject case-insensitive clash
    const created = await backend.createPage({
      parent: "Work",
      name: "Inbox",
      content: "- First item",
    });
    expect(created.path).toBe("Work/Inbox");
    await expect(
      backend.createPage({ parent: "Work", name: "inbox" }),
    ).rejects.toMatchObject({ code: "already-exists" });

    // 2. Append + expectedSha conflict guard
    const appended = await backend.editPage({
      path: "Work/Inbox",
      mode: "append",
      content: "- Second item",
      expectedSha: created.sha,
    });
    expect((await backend.readPage("Work/Inbox")).content).toBe(
      "- First item\n- Second item",
    );

    // Stale SHA must be rejected without modifying the file
    await expect(
      backend.editPage({
        path: "Work/Inbox",
        mode: "replace",
        content: "overwrite",
        expectedSha: created.sha,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(appended.sha).not.toBe(created.sha);

    // 3. Move/rename updates sub-pages, .assets/, [[Page links]], and favorites atomically
    const moved = await backend.moveOrRenamePage({
      from: "Work/Old",
      newParent: "Work",
      newName: "Renamed",
    });
    expect(moved.to).toBe("Work/Renamed");
    expect(moved.linksUpdated).toBe(1);
    const filesAfterMove = remote.currentFiles();
    expect(filesAfterMove["Work/Old.md"]).toBeUndefined();
    expect(filesAfterMove["Work/Renamed.md"]).toBeTruthy();
    expect(filesAfterMove["Work/Renamed/Sub.md"]).toBeTruthy();
    expect(filesAfterMove["Work/Renamed/.assets/pic.png"]).toBeTruthy();
    expect((await backend.readPage("Home")).content).toBe(
      "Link to [[Work/Renamed]] and [[Work/Renamed/Sub]].\n",
    );
    expect(await backend.listFavorites()).toEqual(["Work/Renamed", "Home"]);

    // 4. Trash moves page + sub-page into .trash/<id>/ with .item.json (never permanent delete)
    const trashed = await backend.trashPage("Work/Renamed");
    expect(trashed.subPageCount).toBe(1);
    const filesAfterTrash = remote.currentFiles();
    expect(filesAfterTrash["Work/Renamed.md"]).toBeUndefined();
    expect(filesAfterTrash["Work/Renamed/Sub.md"]).toBeUndefined();
    expect(
      filesAfterTrash[`.trash/${trashed.trashId}/.item.json`],
    ).toBeTruthy();
    expect(
      filesAfterTrash[`.trash/${trashed.trashId}/Renamed.md`],
    ).toBeTruthy();
    expect(
      filesAfterTrash[`.trash/${trashed.trashId}/Renamed/Sub.md`],
    ).toBeTruthy();
    expect(await backend.listFavorites()).toEqual(["Home"]);
  });

  it("uses batched remote.getBlobs in searchNotes, readPage, and moveOrRenamePage", async () => {
    const remote = new FakeGitHubRemote();
    await remote.seed({
      "A.md": "# A\nSee [[B]]\n",
      "B.md": "# B\nKeyword alpha here\n",
      "C.md": "# C\nAnother alpha mention\n",
    });

    let getBlobCalls = 0;
    let getBlobsCalls = 0;
    const origGetBlob = remote.getBlob.bind(remote);
    remote.getBlob = async (sha: string) => {
      getBlobCalls += 1;
      return origGetBlob(sha);
    };
    const batchedRemote = Object.assign(remote, {
      getBlobs: async (shas: readonly string[]) => {
        getBlobsCalls += 1;
        const out: Record<string, string> = {};
        for (const sha of shas) {
          out[sha] = await origGetBlob(sha);
        }
        return out;
      },
    });

    const backend = new GitHubNotesBackend(batchedRemote);
    const hits = await backend.searchNotes("alpha");
    expect(hits.map((h) => h.path)).toEqual(["B", "C"]);
    expect(getBlobsCalls).toBe(1);
    expect(getBlobCalls).toBe(0);

    const pageB = await backend.readPage("B");
    expect(pageB.backlinks).toEqual(["A"]);
    expect(getBlobsCalls).toBe(2);
    expect(getBlobCalls).toBe(0);

    const moved = await backend.moveOrRenamePage({ from: "B", newName: "B2" });
    expect(moved.linksUpdated).toBe(1);
    expect(getBlobsCalls).toBe(3);
    expect(getBlobCalls).toBe(0);
  });
});

describe("MCP Streamable HTTP handler (mcp-handler.ts)", () => {
  it("enforces Bearer auth, read-only vs read-write tool visibility, and JSON-RPC 2.0 responses", async () => {
    expect(constantTimeEqual("secret-1", "secret-1")).toBe(true);
    expect(constantTimeEqual("secret-1", "secret-2")).toBe(false);
    expect(constantTimeEqual("short", "longer")).toBe(false);
    expect(MCP_TOOLS).toHaveLength(8);

    const remote = new FakeGitHubRemote();
    await remote.seed({ "Inbox.md": "# Inbox\n" });
    const backend = new GitHubNotesBackend(remote);

    const handler = createMcpHandler({
      backend,
      auth: {
        readWriteToken: "rw-secret-token",
        readOnlyToken: "ro-secret-token",
      },
    });

    const rpc = (
      token: string | null,
      body: Record<string, unknown>,
    ): Promise<Response> =>
      handler(
        new Request("https://notes-mcp.example.workers.dev/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        }),
      );

    // 1. Missing or wrong token -> 401
    const unauth = await rpc(null, { jsonrpc: "2.0", id: 1, method: "ping" });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("WWW-Authenticate")).toContain("Bearer");

    const badToken = await rpc("wrong", { jsonrpc: "2.0", id: 1, method: "ping" });
    expect(badToken.status).toBe(401);

    // 2. Initialize & notifications/initialized
    const initRes = await rpc("rw-secret-token", {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: MCP_PROTOCOL_VERSION },
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result: { protocolVersion: string; capabilities: { tools: unknown } };
    };
    expect(initJson.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);

    const notifRes = await rpc("rw-secret-token", {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notifRes.status).toBe(202);

    // 3. Read-only token only sees the 4 read-only tools and cannot call write tools
    const roListRes = await rpc("ro-secret-token", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    const roList = (await roListRes.json()) as {
      result: { tools: { name: string }[] };
    };
    expect(roList.result.tools.map((t) => t.name).sort()).toEqual([
      "list_favorites",
      "list_pages",
      "read_page",
      "search_notes",
    ]);

    const roWriteRes = await rpc("ro-secret-token", {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "create_page", arguments: { name: "Blocked" } },
    });
    const roWrite = (await roWriteRes.json()) as {
      result: { isError: boolean };
    };
    expect(roWrite.result.isError).toBe(true);
    expect(remote.currentFiles()["Blocked.md"]).toBeUndefined();

    // 4. Read-write token sees all 8 tools and can append to Inbox
    const rwListRes = await rpc("rw-secret-token", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/list",
    });
    const rwList = (await rwListRes.json()) as {
      result: { tools: { name: string }[] };
    };
    expect(rwList.result.tools).toHaveLength(8);

    const rwCallRes = await rpc("rw-secret-token", {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "edit_page",
        arguments: {
          path: "Inbox",
          mode: "append",
          content: "- Added by MCP",
        },
      },
    });
    const rwCall = (await rwCallRes.json()) as {
      result: { isError?: boolean };
    };
    expect(rwCall.result.isError).toBeFalsy();
    expect((await backend.readPage("Inbox")).content).toContain(
      "- Added by MCP",
    );
  });
});
