import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { emptySyncState, gitBlobSha, type ShaMap, type SyncState } from "../src/core/sync-plan";
import {
  MASS_DELETE_MIN,
  MAX_ATTEMPTS,
  RemoteError,
  runSync,
  type MergeFn,
  type Remote,
  type RemoteHead,
  type SyncStoreLike,
  type TreeChange,
} from "../src/core/sync-run";

const hex = (n: number) => n.toString(16).padStart(40, "0");

/** An in-memory GitHub: commits, trees and blobs, with hooks to act like another device. */
class FakeRemote implements Remote {
  blobs = new Map<string, string>();
  trees = new Map<string, ShaMap>();
  commits = new Map<string, { tree: string; parent: string | null; message: string }>();
  head: string | null = null;
  private n = 0;
  calls: string[] = [];
  beforeUpdateRef: (() => Promise<void>) | null = null;
  onGetBlob: ((sha: string) => Promise<void>) | null = null;
  failWith: RemoteError | null = null;

  private check(name: string) {
    this.calls.push(name);
    if (this.failWith) throw this.failWith;
  }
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

  /** The files at the head, as text. */
  files(): Record<string, string> {
    if (!this.head) return {};
    const tree = this.trees.get(this.commits.get(this.head)!.tree)!;
    return Object.fromEntries(Object.entries(tree).map(([p, s]) => [p, this.blobs.get(s)!]));
  }
  messages(): string[] {
    const out: string[] = [];
    for (let c = this.head; c; c = this.commits.get(c)!.parent) out.unshift(this.commits.get(c)!.message);
    return out;
  }
  /** Another device pushes: text sets a file, null deletes it. */
  async push(changes: Record<string, string | null>, message = "Other device") {
    const files = this.head ? { ...this.trees.get(this.commits.get(this.head)!.tree)! } : {};
    for (const [p, t] of Object.entries(changes)) {
      if (t === null) delete files[p];
      else files[p] = await this.put(t);
    }
    this.head = this.newCommit(this.newTree(files), this.head, message);
  }

  async getHead(): Promise<RemoteHead | null> {
    this.check("getHead");
    return this.head ? { commit: this.head, tree: this.commits.get(this.head)!.tree } : null;
  }
  async getFiles(tree: string) {
    this.check("getFiles");
    return { ...this.trees.get(tree)! };
  }
  async getBlob(sha: string) {
    this.check("getBlob");
    if (this.onGetBlob) await this.onGetBlob(sha);
    return this.blobs.get(sha)!;
  }
  async createBlob(text: string) {
    this.check("createBlob");
    return this.put(text);
  }
  async createTree(baseTree: string, changes: TreeChange[]) {
    this.check("createTree");
    const files = { ...this.trees.get(baseTree)! };
    for (const c of changes) {
      if (c.sha === null) delete files[c.path];
      else files[c.path] = c.sha;
    }
    return this.newTree(files);
  }
  async createCommit(message: string, tree: string, parent: string) {
    this.check("createCommit");
    return this.newCommit(tree, parent, message);
  }
  async updateRef(commit: string, expected: string) {
    this.check("updateRef");
    if (this.beforeUpdateRef) await this.beforeUpdateRef();
    if (this.head !== expected) return false;
    this.head = commit;
    return true;
  }
  async createFirstFile(path: string, text: string, message: string) {
    this.check("createFirstFile");
    if (this.head) throw new Error("not empty");
    this.head = this.newCommit(this.newTree({ [path]: await this.put(text) }), null, message);
  }
}

class MemoryStore implements SyncStoreLike {
  state: SyncState | null;
  bases = new Map<string, string>();
  constructor(state: SyncState | null = emptySyncState("main")) {
    this.state = state;
  }
  async load(branch: string) {
    return this.state && this.state.branch === branch ? structuredClone(this.state) : this.state === null ? null : emptySyncState(branch);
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

// A line-based test merge: lines changed on one side only are taken; null when both changed the same line.
const lineMerge: MergeFn = (base, local, remote) => {
  const b = base.split("\n"), l = local.split("\n"), r = remote.split("\n");
  if (b.length !== l.length || b.length !== r.length) return null;
  const out: string[] = [];
  for (let i = 0; i < b.length; i++) {
    if (l[i] === r[i]) out.push(l[i]);
    else if (l[i] === b[i]) out.push(r[i]);
    else if (r[i] === b[i]) out.push(l[i]);
    else return null;
  }
  return out.join("\n");
};

/** A device: its notes folder, its sync store, and a sync function against the shared remote. */
const device = (remote: FakeRemote, files: Record<string, string> = {}) => {
  const fs = new MemoryFileSystem(files);
  const store = new MemoryStore();
  return { fs, store, sync: () => runSync({ fs, store, remote, branch: "main", merge: lineMerge }) };
};
const pages = (fs: MemoryFileSystem) => Object.fromEntries(Object.entries(fs.snapshot()).filter(([p]) => !p.endsWith("/")));

describe("runSync: first syncs", () => {
  it("uploads everything into an empty repo in one sync", async () => {
    const remote = new FakeRemote();
    const pc = device(remote, { "Home.md": "home", "Work.md": "work", "Work/Week.md": "w", "pic.png": "x" });
    const r = await pc.sync();
    expect(r.ok).toBe(true);
    expect(remote.files()).toEqual({ "Home.md": "home", "Work.md": "work", "Work/Week.md": "w" });
    expect(pc.store.state!.commit).toBe(remote.head);
    expect(Object.keys(pc.store.state!.files).sort()).toEqual(["Home.md", "Work.md", "Work/Week.md"]);
    expect(pc.store.bases.get("Work/Week.md")).toBe("w");
  });

  it("does nothing with an empty repo and no notes", async () => {
    const remote = new FakeRemote();
    const r = await device(remote).sync();
    expect(r).toMatchObject({ ok: true, commit: null });
    expect(remote.head).toBe(null);
  });

  it("downloads everything onto a new device", async () => {
    const remote = new FakeRemote();
    await remote.push({ "Home.md": "home", "Work/Week.md": "w", "image.png": "bin" });
    const phone = device(remote);
    const r = await phone.sync();
    expect(r).toMatchObject({ ok: true, downloaded: ["Home.md", "Work/Week.md"] });
    expect(pages(phone.fs)).toEqual({ "Home.md": "home", "Work/Week.md": "w" });
    expect(phone.store.state!.commit).toBe(remote.head);
  });
});

describe("runSync: everyday syncs", () => {
  const setup = async () => {
    const remote = new FakeRemote();
    const pc = device(remote, { "a.md": "1\n2\n3", "b.md": "b" });
    await pc.sync();
    const phone = device(remote);
    await phone.sync();
    return { remote, pc, phone };
  };

  it("makes no commit and no uploads when nothing changed", async () => {
    const { remote, pc } = await setup();
    const head = remote.head;
    remote.calls = [];
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: true, commit: head, message: null, uploaded: [] });
    expect(remote.calls).toEqual(["getHead"]);
  });

  it("sends edits, new pages and deletes in one commit with a readable message", async () => {
    const { remote, pc } = await setup();
    await pc.fs.writeText("a.md", "1\n2\nthree");
    await pc.fs.writeText("c.md", "new");
    await pc.fs.remove("b.md");
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: true, message: "Sync: 1 edited, 1 added, 1 deleted" });
    expect(remote.files()).toEqual({ "a.md": "1\n2\nthree", "c.md": "new" });
    expect(remote.messages().length).toBe(3); // first upload, the setup sync, this one
  });

  it("brings the other device's edits, new pages and deletes here", async () => {
    const { pc, phone } = await setup();
    await pc.fs.writeText("a.md", "1\ntwo\n3");
    await pc.fs.writeText("c.md", "new");
    await pc.fs.remove("b.md");
    await pc.sync();
    const r = await phone.sync();
    expect(r).toMatchObject({ ok: true, downloaded: ["a.md", "c.md"], deletedLocal: ["b.md"] });
    expect(pages(phone.fs)).toEqual({ "a.md": "1\ntwo\n3", "c.md": "new" });
  });

  it("merges edits to different lines of the same page on both devices", async () => {
    const { remote, pc, phone } = await setup();
    await pc.fs.writeText("a.md", "ONE\n2\n3");
    await pc.sync();
    await phone.fs.writeText("a.md", "1\n2\nTHREE");
    const r = await phone.sync();
    expect(r).toMatchObject({ ok: true, merged: ["a.md"], conflicts: [] });
    expect(await phone.fs.readText("a.md")).toBe("ONE\n2\nTHREE");
    expect(remote.files()["a.md"]).toBe("ONE\n2\nTHREE");
    await pc.sync();
    expect(await pc.fs.readText("a.md")).toBe("ONE\n2\nTHREE");
  });

  it("doesn't merge against a saved base copy that doesn't match the sync state (a crash mid-save)", async () => {
    const { remote, phone, pc } = await setup();
    // A crash left a base copy that doesn't match the state's SHA for a.md. Merging against it
    // would quietly drop the PC's "ONE".
    phone.store.bases.set("a.md", "ONE\n2\n3");
    await pc.fs.writeText("a.md", "ONE\n2\n3");
    await pc.sync();
    await phone.fs.writeText("a.md", "1\n2\nTHREE");
    const r = await phone.sync();
    expect(r).toMatchObject({ ok: true, merged: [], conflicts: [{ path: "a.md", kind: "merge" }] });
    expect(await phone.fs.readText("a.md")).toBe("1\n2\nTHREE");
    expect(remote.files()["a.md"]).toBe("ONE\n2\n3");
  });

  it("leaves a real conflict untouched on both sides while syncing everything else", async () => {
    const { remote, pc, phone } = await setup();
    await pc.fs.writeText("a.md", "PC\n2\n3");
    await pc.sync();
    await phone.fs.writeText("a.md", "PHONE\n2\n3");
    await phone.fs.writeText("b.md", "b2");
    const baseBefore = phone.store.state!.files["a.md"];
    const r = await phone.sync();
    // A conflict carries GitHub's text, so it can be resolved later, even offline.
    expect(r).toMatchObject({
      ok: true,
      conflicts: [{ path: "a.md", kind: "merge", remoteText: "PC\n2\n3", remoteSha: await gitBlobSha("PC\n2\n3") }],
      uploaded: ["b.md"],
    });
    expect(await phone.fs.readText("a.md")).toBe("PHONE\n2\n3");
    expect(remote.files()).toMatchObject({ "a.md": "PC\n2\n3", "b.md": "b2" });
    expect(phone.store.state!.files["a.md"]).toBe(baseBefore);
    // The next sync must still see the conflict, not mistake it for a local edit and upload over the PC's text.
    const r2 = await phone.sync();
    expect(r2).toMatchObject({ ok: true, conflicts: [{ path: "a.md", kind: "merge" }], uploaded: [] });
    expect(remote.files()["a.md"]).toBe("PC\n2\n3");
  });

  it("reports the same new page made differently on both devices as a conflict", async () => {
    const { remote, pc, phone } = await setup();
    await pc.fs.writeText("n.md", "from pc");
    await pc.sync();
    await phone.fs.writeText("n.md", "from phone");
    const r = await phone.sync();
    expect(r).toMatchObject({
      ok: true,
      conflicts: [{ path: "n.md", kind: "add-add", remoteText: "from pc", remoteSha: await gitBlobSha("from pc") }],
    });
    expect(await phone.fs.readText("n.md")).toBe("from phone");
    expect(remote.files()["n.md"]).toBe("from pc");
    expect(await phone.sync()).toMatchObject({ ok: true, conflicts: [{ path: "n.md", kind: "add-add" }], uploaded: [] });
    expect(remote.files()["n.md"]).toBe("from pc");
  });

  it("keeps both copies when a page is renamed here and edited there", async () => {
    const { remote, pc, phone } = await setup();
    await pc.fs.writeText("b.md", "b edited");
    await pc.sync();
    await phone.fs.rename("b.md", "renamed.md");
    const r = await phone.sync();
    expect(r.ok).toBe(true);
    expect(pages(phone.fs)).toMatchObject({ "b.md": "b edited", "renamed.md": "b" });
    expect(remote.files()).toMatchObject({ "b.md": "b edited", "renamed.md": "b" });
  });

  it("keeps an edit when the other device deleted the page", async () => {
    const { remote, pc, phone } = await setup();
    await pc.fs.remove("b.md");
    await pc.sync();
    await phone.fs.writeText("b.md", "still needed");
    await phone.sync();
    expect(remote.files()["b.md"]).toBe("still needed");
    await pc.sync();
    expect(await pc.fs.readText("b.md")).toBe("still needed");
  });

  it("sends a move as one commit", async () => {
    const { remote, pc } = await setup();
    await pc.fs.rename("b.md", "Archive/b.md");
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: true, message: "Sync: 1 moved" });
    expect(remote.files()).toEqual({ "a.md": "1\n2\n3", "Archive/b.md": "b" });
  });

  it("never touches files it doesn't sync, here or on GitHub", async () => {
    const { remote, pc } = await setup();
    await remote.push({ "image.png": "bin", ".github/x.md": "y" });
    await pc.fs.writeText("local.txt", "mine");
    await pc.fs.writeText("a.md", "edited");
    await pc.sync();
    expect(remote.files()).toMatchObject({ "image.png": "bin", ".github/x.md": "y", "a.md": "edited" });
    expect(pages(pc.fs)["image.png"]).toBeUndefined();
    expect(pages(pc.fs)["local.txt"]).toBe("mine");
  });
});

describe("runSync: safety", () => {
  const setup = async () => {
    const remote = new FakeRemote();
    const pc = device(remote, { "a.md": "1\n2\n3", "b.md": "b" });
    await pc.sync();
    return { remote, pc };
  };

  it("retries from the start when another device pushed during the sync", async () => {
    const { remote, pc } = await setup();
    await pc.fs.writeText("a.md", "1\n2\nmine");
    let pushed = false;
    remote.beforeUpdateRef = async () => {
      if (!pushed) {
        pushed = true;
        await remote.push({ "c.md": "theirs" });
      }
    };
    const r = await pc.sync();
    expect(r.ok).toBe(true);
    expect(remote.files()).toMatchObject({ "a.md": "1\n2\nmine", "c.md": "theirs" });
    expect(await pc.fs.readText("c.md")).toBe("theirs");
    expect(pc.store.state!.commit).toBe(remote.head);
  });

  it(`gives up after ${MAX_ATTEMPTS} tries if GitHub keeps moving, changing nothing here`, async () => {
    const { remote, pc } = await setup();
    await pc.fs.writeText("a.md", "mine");
    const before = structuredClone(pc.store.state);
    let k = 0;
    remote.beforeUpdateRef = async () => remote.push({ [`x${++k}.md`]: "x" });
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: false, error: "busy" });
    expect(pages(pc.fs)).toEqual({ "a.md": "mine", "b.md": "b" });
    expect(pc.store.state).toEqual(before);
  });

  it("never overwrites a page the user changed while the sync was running", async () => {
    const { remote, pc } = await setup();
    await remote.push({ "a.md": "1\n2\nremote" });
    const baseBefore = pc.store.state!.files["a.md"];
    remote.onGetBlob = async () => {
      remote.onGetBlob = null;
      await pc.fs.writeText("a.md", "typed just now\n2\n3");
    };
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: true, skipped: ["a.md"] });
    expect(await pc.fs.readText("a.md")).toBe("typed just now\n2\n3");
    expect(pc.store.state!.files["a.md"]).toBe(baseBefore);
    const r2 = await pc.sync();
    expect(r2).toMatchObject({ ok: true, merged: ["a.md"] });
    expect(await pc.fs.readText("a.md")).toBe("typed just now\n2\nremote");
  });

  it("stops without touching anything when the sync data is damaged", async () => {
    const remote = new FakeRemote();
    await remote.push({ "a.md": "remote" });
    const fs = new MemoryFileSystem({ "a.md": "local" });
    const store = new MemoryStore(null);
    const r = await runSync({ fs, store, remote, branch: "main", merge: lineMerge });
    expect(r).toMatchObject({ ok: false, error: "damaged-state" });
    expect(pages(fs)).toEqual({ "a.md": "local" });
    expect(remote.files()).toEqual({ "a.md": "remote" });
  });

  it("passes GitHub errors on as a result, changing nothing here", async () => {
    const { remote, pc } = await setup();
    await pc.fs.writeText("a.md", "mine");
    const before = structuredClone(pc.store.state);
    remote.failWith = new RemoteError("auth", "Token expired");
    expect(await pc.sync()).toEqual({ ok: false, error: "auth", message: "Token expired" });
    remote.failWith = new RemoteError("offline", "No connection");
    expect(await pc.sync()).toMatchObject({ ok: false, error: "offline" });
    expect(pc.store.state).toEqual(before);
    expect(await pc.fs.readText("a.md")).toBe("mine");
  });

  it("stops before deleting most of the pages on GitHub, unless the user confirmed it", async () => {
    expect(MASS_DELETE_MIN).toBe(10);
    const remote = new FakeRemote();
    const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}.md`, `page ${i}`]));
    const fs = new MemoryFileSystem(files);
    const store = new MemoryStore();
    await runSync({ fs, store, remote, branch: "main", merge: lineMerge });
    // The notes folder is suddenly almost empty (a wrong folder, a failed copy…).
    for (let i = 0; i < 15; i++) await fs.remove(`p${i}.md`);
    const r = await runSync({ fs, store, remote, branch: "main", merge: lineMerge });
    expect(r).toMatchObject({ ok: false, error: "mass-delete" });
    if (!r.ok) expect(r.message).toContain("15 of 20");
    expect(Object.keys(remote.files())).toHaveLength(20);
    // After the user confirms, it goes through.
    await fs.writeText("p0.md", "page 0");
    const many = await runSync({ fs, store, remote, branch: "main", merge: lineMerge, allowMassDelete: true });
    expect(many.ok).toBe(true);
    expect(Object.keys(remote.files())).toHaveLength(6);
  });

  it("lets a normal clean-up of a few pages through", async () => {
    const remote = new FakeRemote();
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}.md`, `page ${i}`]));
    const fs = new MemoryFileSystem(files);
    const store = new MemoryStore();
    await runSync({ fs, store, remote, branch: "main", merge: lineMerge });
    for (let i = 0; i < 6; i++) await fs.remove(`p${i}.md`); // exactly half
    expect(await runSync({ fs, store, remote, branch: "main", merge: lineMerge })).toMatchObject({ ok: true });
    expect(Object.keys(remote.files())).toHaveLength(6);
  });

  it("skips GitHub files whose names differ only in capitals, deleting neither", async () => {
    const { remote, pc } = await setup();
    await remote.push({ "Note.md": "one", "note.md": "two" });
    const r = await pc.sync();
    expect(r).toMatchObject({ ok: true, caseClashes: [["Note.md", "note.md"]] });
    expect(pages(pc.fs)["Note.md"]).toBeUndefined();
    expect(remote.files()).toMatchObject({ "Note.md": "one", "note.md": "two" });
  });
});
