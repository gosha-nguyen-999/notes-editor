import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import {
  emptySyncState,
  gitBlobSha,
  type ShaMap,
  type SyncState,
} from "../src/core/sync-plan";
import {
  runSync,
  type Remote,
  type RemoteHead,
  type SyncStoreLike,
  type TreeChange,
} from "../src/core/sync-run";

const hex = (n: number) => n.toString(16).padStart(40, "0");

class FakeRemote implements Remote {
  blobs = new Map<string, string>();
  trees = new Map<string, ShaMap>();
  commits = new Map<
    string,
    { tree: string; parent: string | null; message: string }
  >();
  head: string | null = null;
  private n = 0;

  private async put(text: string) {
    const sha = await gitBlobSha(text);
    this.blobs.set(sha, text);
    return sha;
  }

  private newTree(files: ShaMap) {
    const id = `tree-${++this.n}`;
    this.trees.set(id, { ...files });
    return id;
  }

  private newCommit(tree: string, parent: string | null, message: string) {
    const id = hex(++this.n);
    this.commits.set(id, { tree, parent, message });
    return id;
  }

  async getHead(): Promise<RemoteHead | null> {
    return this.head
      ? { commit: this.head, tree: this.commits.get(this.head)!.tree }
      : null;
  }

  async getFiles(tree: string): Promise<ShaMap> {
    return { ...this.trees.get(tree)! };
  }

  async getBlob(sha: string): Promise<string> {
    return this.blobs.get(sha)!;
  }

  async createBlob(text: string): Promise<string> {
    return this.put(text);
  }

  async createTree(baseTree: string, changes: TreeChange[]): Promise<string> {
    const files = { ...this.trees.get(baseTree)! };
    for (const c of changes) {
      if (c.sha === null) delete files[c.path];
      else files[c.path] = c.sha;
    }
    return this.newTree(files);
  }

  async createCommit(
    message: string,
    tree: string,
    parent: string,
  ): Promise<string> {
    return this.newCommit(tree, parent, message);
  }

  async updateRef(commit: string, expected: string): Promise<boolean> {
    if (this.head !== expected) return false;
    this.head = commit;
    return true;
  }

  async createFirstFile(
    path: string,
    text: string,
    message: string,
  ): Promise<void> {
    if (this.head) throw new Error("not empty");
    this.head = this.newCommit(
      this.newTree({ [path]: await this.put(text) }),
      null,
      message,
    );
  }
}

class MemoryStore implements SyncStoreLike {
  state: SyncState = emptySyncState("main");
  bases = new Map<string, string>();

  async load(branch: string) {
    return this.state.branch === branch
      ? structuredClone(this.state)
      : emptySyncState(branch);
  }

  async readBase(path: string) {
    return this.bases.get(path) ?? null;
  }

  async commit(state: SyncState, changed: Record<string, string | null>) {
    for (const [p, t] of Object.entries(changed)) {
      if (t === null) this.bases.delete(p);
      else this.bases.set(p, t);
    }
    this.state = structuredClone(state);
  }
}

describe("runSync: first sync into an empty repo", () => {
  it("reports the bootstrapped single file in uploaded and sets message", async () => {
    const remote = new FakeRemote();
    const fs = new MemoryFileSystem({ "Home.md": "# Home\n" });
    const store = new MemoryStore();

    const res = await runSync({
      fs,
      store,
      remote,
      branch: "main",
      merge: () => null,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.uploaded).toEqual(["Home.md"]);
    expect(res.message).toBe("Sync: 1 added");
    expect(res.commit).toBe(remote.head);
  });

  it("includes the first file alongside the remaining files when uploading multiple into an empty repo", async () => {
    const remote = new FakeRemote();
    const fs = new MemoryFileSystem({
      "A.md": "a",
      "B.md": "b",
      "C.md": "c",
    });
    const store = new MemoryStore();

    const res = await runSync({
      fs,
      store,
      remote,
      branch: "main",
      merge: () => null,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.uploaded).toEqual(["A.md", "B.md", "C.md"]);
    expect(res.message).toBe("Sync: 2 added");
  });
});
