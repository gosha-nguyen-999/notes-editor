import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageStore } from "../src/core/pages";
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

const makeDevice = (
  remote: FakeRemote,
  files: Record<string, string> = {},
) => {
  const fs = new MemoryFileSystem(files);
  const store = new MemoryStore();
  return {
    fs,
    store,
    sync: () =>
      runSync({
        fs,
        store,
        remote,
        branch: "main",
        merge: () => null,
      }),
  };
};

describe("runSync: empty parent folder cleanup", () => {
  it("removes empty parent folders after deleting a page with children", async () => {
    const remote = new FakeRemote();
    const devA = makeDevice(remote, {
      "Home.md": "home",
      "Work.md": "work",
      "Work/Week.md": "week",
    });
    const devB = makeDevice(remote);

    expect((await devA.sync()).ok).toBe(true);
    expect((await devB.sync()).ok).toBe(true);
    expect(await devB.fs.exists("Work")).toBe("dir");

    // Device A deletes Work and its child page
    await devA.fs.remove("Work/Week.md");
    await devA.fs.remove("Work");
    await devA.fs.remove("Work.md");
    expect((await devA.sync()).ok).toBe(true);

    // Device B syncs: files and the now-empty Work/ folder are gone, no phantom page
    const resB = await devB.sync();
    expect(resB.ok).toBe(true);
    expect(await devB.fs.exists("Work.md")).toBe(null);
    expect(await devB.fs.exists("Work/Week.md")).toBe(null);
    expect(await devB.fs.exists("Work")).toBe(null);
    expect(devB.fs.snapshot()).toEqual({ "Home.md": "home" });

    const tree = await new PageStore(devB.fs).listTree();
    expect(tree.map((n) => n.name)).toEqual(["Home"]);
  });

  it("walks up and removes nested empty parent folders without removing notes root", async () => {
    const remote = new FakeRemote();
    const devA = makeDevice(remote, {
      "Work.md": "work",
      "Work/Q1.md": "q1",
      "Work/Q1/Week.md": "week",
    });
    const devB = makeDevice(remote);

    expect((await devA.sync()).ok).toBe(true);
    expect((await devB.sync()).ok).toBe(true);

    await devA.fs.remove("Work/Q1/Week.md");
    await devA.fs.remove("Work/Q1");
    await devA.fs.remove("Work/Q1.md");
    await devA.fs.remove("Work");
    await devA.fs.remove("Work.md");
    expect((await devA.sync()).ok).toBe(true);

    const resB = await devB.sync();
    expect(resB.ok).toBe(true);
    expect(await devB.fs.exists("Work/Q1")).toBe(null);
    expect(await devB.fs.exists("Work")).toBe(null);
    expect(await devB.fs.exists("")).toBe("dir");
    expect(devB.fs.snapshot()).toEqual({});
  });

  it("keeps a folder that still holds an unsynced file", async () => {
    const remote = new FakeRemote();
    const devA = makeDevice(remote, {
      "Home.md": "home",
      "Work.md": "work",
      "Work/Week.md": "week",
      "Work/Q1/Day.md": "day",
    });
    const devB = makeDevice(remote);

    expect((await devA.sync()).ok).toBe(true);
    expect((await devB.sync()).ok).toBe(true);

    // Device B keeps an unsynced file inside Work/
    await devB.fs.writeText("Work/pic.png", "binary-placeholder");

    // Device A deletes Work and its sub-pages
    await devA.fs.remove("Work/Q1/Day.md");
    await devA.fs.remove("Work/Q1");
    await devA.fs.remove("Work/Week.md");
    await devA.fs.remove("Work");
    await devA.fs.remove("Work.md");
    expect((await devA.sync()).ok).toBe(true);

    // Device B removes empty Work/Q1/ but keeps Work/ because Work/pic.png is still there
    const resB = await devB.sync();
    expect(resB.ok).toBe(true);
    expect(await devB.fs.exists("Work/Q1")).toBe(null);
    expect(await devB.fs.exists("Work")).toBe("dir");
    expect(await devB.fs.readText("Work/pic.png")).toBe("binary-placeholder");
  });
});
