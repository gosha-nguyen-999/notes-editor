import { describe, expect, it } from "vitest";
import {
  caseClashes,
  commitMessage,
  emptySyncState,
  gitBlobSha,
  isPagePath,
  isSyncedPath,
  parseSyncState,
  planSync,
  serializeSyncState,
  type ShaMap,
} from "../src/core/sync-plan";

const sha = (c: string) => c.repeat(40).slice(0, 40); // a fake 40-hex SHA from one character

describe("isSyncedPath", () => {
  it("syncs pages, the trash and the app's settings, and nothing else", () => {
    for (const p of ["Home.md", "Work/Week 2.md", "Hòa/Ghi chú.md", ".trash/abc/.item.json", ".trash/abc/Work.md", ".trash/abc/Work/x.png"]) {
      expect(isSyncedPath(p)).toBe(true);
    }
    for (const p of [".notes-editor/settings.json", ".notes-editor/devices/office-pc.json"]) expect(isSyncedPath(p)).toBe(true);
    for (const p of [
      "image.png",
      "Work/notes.txt",
      ".github/README.md",
      ".git/config",
      "Work/.hidden/a.md",
      ".notes-editor/notes.md",
      ".trash/loose.md",
      "a//b.md",
      "../a.md",
      "",
    ]) {
      expect(isSyncedPath(p)).toBe(false);
    }
  });

  it("calls only real pages pages", () => {
    expect(isPagePath("Work/Week 2.md")).toBe(true);
    expect(isPagePath(".trash/abc/Work.md")).toBe(false);
    expect(isPagePath(".notes-editor/settings.json")).toBe(false);
  });
});

describe("planSync", () => {
  const plan = (base: ShaMap, local: ShaMap, remote: ShaMap) => planSync(base, local, remote).map((a) => `${a.action} ${a.path}`);

  it("does nothing when nothing changed", () => {
    expect(plan({ "a.md": sha("1") }, { "a.md": sha("1") }, { "a.md": sha("1") })).toEqual([]);
  });

  it("uploads changes made only here: edits, new pages and deletes", () => {
    const base = { "a.md": sha("1"), "b.md": sha("2") };
    expect(plan(base, { "a.md": sha("9"), "c.md": sha("3") }, base)).toEqual(["upload a.md", "delete-remote b.md", "upload c.md"]);
  });

  it("downloads changes made only on GitHub: edits, new pages and deletes", () => {
    const base = { "a.md": sha("1"), "b.md": sha("2") };
    expect(plan(base, base, { "a.md": sha("9"), "c.md": sha("3") })).toEqual(["download a.md", "delete-local b.md", "download c.md"]);
  });

  it("merges a page edited on both sides", () => {
    expect(plan({ "a.md": sha("1") }, { "a.md": sha("2") }, { "a.md": sha("3") })).toEqual(["merge a.md"]);
  });

  it("needs nothing but a base update when both sides made the same change", () => {
    expect(plan({ "a.md": sha("1"), "b.md": sha("2") }, { "a.md": sha("5") }, { "a.md": sha("5") })).toEqual(["same a.md", "same b.md"]);
    expect(plan({}, { "n.md": sha("4") }, { "n.md": sha("4") })).toEqual(["same n.md"]);
  });

  it("never drops an edit when the other side deleted the page", () => {
    expect(plan({ "a.md": sha("1") }, { "a.md": sha("2") }, {})).toEqual(["keep-local a.md"]);
    expect(plan({ "a.md": sha("1") }, {}, { "a.md": sha("3") })).toEqual(["keep-remote a.md"]);
  });

  it("flags the same new page made differently on both sides", () => {
    expect(plan({}, { "n.md": sha("1") }, { "n.md": sha("2") })).toEqual(["add-add n.md"]);
  });

  it("handles a rename here while the page was edited on GitHub as delete + add, keeping both", () => {
    const base = { "Old.md": sha("1") };
    expect(plan(base, { "New.md": sha("1") }, { "Old.md": sha("2") })).toEqual(["upload New.md", "keep-remote Old.md"]);
  });

  it("ignores files it doesn't sync, on any side", () => {
    expect(plan({ "x.png": sha("1") }, { "x.png": sha("2"), "a.txt": sha("3") }, { ".github/r.md": sha("4") })).toEqual([]);
  });

  it("lists actions sorted by path", () => {
    expect(plan({}, { "b.md": sha("1"), "a.md": sha("2"), "A/z.md": sha("3") }, {}).map((s) => s.split(" ")[1])).toEqual([
      "A/z.md",
      "a.md",
      "b.md",
    ]);
  });
});

describe("commitMessage", () => {
  const msg = (base: ShaMap, local: ShaMap, remote: ShaMap = base) => commitMessage(planSync(base, local, remote), base, local);

  it("counts edited, moved, added and deleted pages, in that order, skipping zeros", () => {
    const base = { "a.md": sha("1"), "b.md": sha("2"), "c.md": sha("3"), "d.md": sha("4") };
    const local = { "a.md": sha("9"), "b.md": sha("2"), "B2/b.md": sha("3"), "e.md": sha("5") };
    // a edited, c moved to B2/b.md (same content), e added, d deleted
    expect(msg(base, local)).toBe("Sync: 1 edited, 1 moved, 1 added, 1 deleted");
  });

  it("counts a page with children moved as each page moved", () => {
    const base = { "A.md": sha("1"), "A/x.md": sha("2") };
    expect(msg(base, { "Z/A.md": sha("1"), "Z/A/x.md": sha("2") })).toBe("Sync: 2 moved");
  });

  it("counts merged and kept pages as edited, and ignores downloads", () => {
    expect(msg({ "a.md": sha("1"), "b.md": sha("2") }, { "a.md": sha("5"), "b.md": sha("6") }, { "a.md": sha("7"), "c.md": sha("8") })).toBe(
      "Sync: 2 edited",
    );
  });

  it("calls trash and settings changes other changes, and a page sent to the trash deleted", () => {
    expect(msg({}, { ".notes-editor/settings.json": sha("1") })).toBe("Sync: other changes");
    expect(msg({ "A.md": sha("1") }, { ".trash/t1/A.md": sha("1"), ".trash/t1/.item.json": sha("2") })).toBe("Sync: 1 deleted");
  });
});

describe("gitBlobSha", () => {
  it("gives the same SHA as git for the file's UTF-8 bytes", async () => {
    expect(await gitBlobSha("")).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    expect(await gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
    expect(await gitBlobSha("hòa\n")).not.toBe(await gitBlobSha("hoa\n"));
    expect(await gitBlobSha("a\r\n")).not.toBe(await gitBlobSha("a\n"));
  });
});

describe("caseClashes", () => {
  it("finds paths that only differ in capitals, which can't both exist on Windows", () => {
    expect(caseClashes(["Work.md", "work.md", "Home.md", "A/x.md", "a/X.md", "a/y.md"])).toEqual([
      ["A/x.md", "a/X.md"],
      ["Work.md", "work.md"],
    ]);
    expect(caseClashes(["a.md", "b.md"])).toEqual([]);
  });
});

describe("sync state file", () => {
  const good = { version: 1, branch: "main", commit: sha("a"), files: { "a.md": sha("1"), ".trash/t/.item.json": sha("2") } };

  it("reads back what it writes", () => {
    expect(parseSyncState(serializeSyncState(good as never), "main")).toEqual(good);
  });

  it("starts empty when there is no file yet", () => {
    expect(parseSyncState(null, "main")).toEqual({ version: 1, branch: "main", commit: null, files: {} });
    expect(emptySyncState("dev")).toEqual({ version: 1, branch: "dev", commit: null, files: {} });
  });

  it("starts empty when the account's branch changed", () => {
    expect(parseSyncState(JSON.stringify(good), "notes")).toEqual(emptySyncState("notes"));
  });

  it("gives null for a damaged file, so the app can stop and say so instead of guessing", () => {
    expect(parseSyncState("{", "main")).toBe(null);
    expect(parseSyncState(JSON.stringify({ ...good, commit: "xyz" }), "main")).toBe(null);
    expect(parseSyncState(JSON.stringify({ ...good, files: { "a.md": "short" } }), "main")).toBe(null);
    expect(parseSyncState(JSON.stringify({ ...good, files: { "../a.md": sha("1") } }), "main")).toBe(null);
    expect(parseSyncState(JSON.stringify({ ...good, version: 2 }), "main")).toBe(null);
  });
});

describe("scanLocal", () => {
  it("gives the git SHA of every synced file in the notes folder", async () => {
    const { MemoryFileSystem } = await import("../src/core/memory-fs");
    const { scanLocal } = await import("../src/core/sync-plan");
    const fs = new MemoryFileSystem({
      "Home.md": "hello\n",
      "Work/Week 2.md": "",
      "Work/pic.png": "x",
      ".git/HEAD": "ref",
      ".trash/t1/.item.json": "{}",
      ".notes-editor/settings.json": "{}",
      "Empty/": "",
    });
    expect(await scanLocal(fs)).toEqual({
      "Home.md": "ce013625030ba8dba906f756967f9e9ca394464a",
      "Work/Week 2.md": "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
      ".trash/t1/.item.json": await gitBlobSha("{}"),
      ".notes-editor/settings.json": await gitBlobSha("{}"),
    });
  });
});
