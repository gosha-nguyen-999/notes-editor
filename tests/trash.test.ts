import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageError, PageStore } from "../src/core/pages";
import { TRASH_DAYS, Trash, describeTrashItem, type TrashItem } from "../src/core/trash";

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-12-01T10:00:00.000Z");

// A clock the tests can move forward.
const clock = (start = T0) => {
  let t = start.getTime();
  return {
    now: () => new Date(t),
    advance: (ms: number) => {
      t += ms;
    },
  };
};

const make = (files: Record<string, string>) => {
  const fs = new MemoryFileSystem(files);
  const c = clock();
  return { fs, c, store: new PageStore(fs), trash: new Trash(fs, c.now) };
};

const sample = () =>
  make({
    "Work.md": "work",
    "Work/Week 2.md": "w2",
    "Work/Week 2/Mon.md": "mon",
    "Work/Week 10.md": "w10",
    "Work/plan.png": "png",
    "home.md": "home",
    "Archive/Old.md": "old",
  });

const titles = async (store: PageStore) => (await store.listTree()).map((n) => n.name);

const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(PageError);
    return (e as PageError).code;
  }
  throw new Error("expected a PageError");
};

describe("moveToTrash", () => {
  it("moves the page, its sub-pages and other files into .trash/<id>/ and returns the item", async () => {
    const { fs, store, trash } = sample();
    const item = await trash.moveToTrash("Work");

    expect(item).toEqual({
      id: item.id,
      title: "Work",
      originalPath: "Work",
      deletedAt: T0.toISOString(),
      subPageCount: 3,
    });
    expect(item.id).toMatch(/^[0-9A-Za-z-]+$/);

    const snap = fs.snapshot();
    const dir = `.trash/${item.id}`;
    expect(snap[`${dir}/Work.md`]).toBe("work");
    expect(snap[`${dir}/Work/Week 2.md`]).toBe("w2");
    expect(snap[`${dir}/Work/Week 2/Mon.md`]).toBe("mon");
    expect(snap[`${dir}/Work/Week 10.md`]).toBe("w10");
    expect(snap[`${dir}/Work/plan.png`]).toBe("png");
    expect(Object.keys(snap).some((k) => k.startsWith("Work"))).toBe(false);
    expect(await titles(store)).toEqual(["Archive", "home"]);
  });

  it("writes the item's details to .item.json in its folder", async () => {
    const { fs, trash } = sample();
    const item = await trash.moveToTrash("Work/Week 2");
    expect(JSON.parse(fs.snapshot()[`.trash/${item.id}/.item.json`])).toEqual({
      title: "Week 2",
      originalPath: "Work/Week 2",
      deletedAt: T0.toISOString(),
      subPageCount: 1,
    });
  });

  it("removes the parent's folder when it becomes empty, but keeps the parent page", async () => {
    const { fs, store, trash } = make({ "A.md": "a", "A/B.md": "b" });
    await trash.moveToTrash("A/B");
    expect(await fs.exists("A")).toBe(null);
    expect(await fs.exists("A.md")).toBe("file");
    expect(await titles(store)).toEqual(["A"]);
  });

  it("trashes a folder-only page", async () => {
    const { fs, store, trash } = sample();
    const item = await trash.moveToTrash("Archive");
    expect(item.subPageCount).toBe(1);
    expect(fs.snapshot()[`.trash/${item.id}/Archive/Old.md`]).toBe("old");
    expect(await titles(store)).toEqual(["home", "Work"]);
  });

  it("gives every item its own id, even in the same millisecond", async () => {
    const { trash } = make({ "A.md": "", "B.md": "", "C.md": "" });
    const ids = [
      (await trash.moveToTrash("A")).id,
      (await trash.moveToTrash("B")).id,
      (await trash.moveToTrash("C")).id,
    ];
    expect(new Set(ids).size).toBe(3);
  });

  it("fails with not-found for a missing page", async () => {
    const { trash } = sample();
    expect(await errorCode(trash.moveToTrash("Nope"))).toBe("not-found");
    expect(await errorCode(trash.moveToTrash(""))).toBe("not-found");
  });
});

describe("list", () => {
  it("is empty when there is no trash", async () => {
    const { trash } = sample();
    expect(await trash.list()).toEqual([]);
  });

  it("lists items newest first", async () => {
    const { c, trash } = sample();
    await trash.moveToTrash("home");
    c.advance(DAY);
    await trash.moveToTrash("Work/Week 10");
    c.advance(DAY);
    await trash.moveToTrash("Archive");
    expect((await trash.list()).map((i) => i.title)).toEqual(["Archive", "Week 10", "home"]);
  });

  it("skips folders with a missing or broken .item.json, and items whose page is missing", async () => {
    const good = JSON.stringify({ title: "X", originalPath: "X", deletedAt: T0.toISOString(), subPageCount: 0 });
    const { trash } = make({
      ".trash/a/X.md": "",
      ".trash/b/.item.json": "{not json",
      ".trash/b/Y.md": "",
      ".trash/c/.item.json": good, // no X.md and no X/ inside
      ".trash/d/.item.json": good,
      ".trash/d/X.md": "x",
      ".trash/stray.txt": "",
    });
    expect((await trash.list()).map((i) => i.id)).toEqual(["d"]);
  });
});

describe("restore", () => {
  it("puts the page back where it was, with its sub-pages and files, and returns its path", async () => {
    const { fs, store, trash } = sample();
    const before = fs.snapshot();
    const item = await trash.moveToTrash("Work");
    expect(await trash.restore(item.id)).toBe("Work");
    expect(fs.snapshot()).toEqual(before);
    expect(await trash.list()).toEqual([]);
    expect(await titles(store)).toEqual(["Archive", "home", "Work"]);
  });

  it("restores a sub-page under its parent", async () => {
    const { store, trash } = sample();
    const item = await trash.moveToTrash("Work/Week 2");
    expect(await trash.restore(item.id)).toBe("Work/Week 2");
    expect(await store.read("Work/Week 2/Mon")).toBe("mon");
  });

  it("restores to the top level when the parent is gone", async () => {
    const { store, trash } = sample();
    const child = await trash.moveToTrash("Work/Week 2");
    await trash.moveToTrash("Work");
    expect(await trash.restore(child.id)).toBe("Week 2");
    expect(await store.read("Week 2/Mon")).toBe("mon");
  });

  it("restores into a parent that was itself restored first", async () => {
    const { trash } = sample();
    const child = await trash.moveToTrash("Work/Week 2");
    const parent = await trash.moveToTrash("Work");
    await trash.restore(parent.id);
    expect(await trash.restore(child.id)).toBe("Work/Week 2");
  });

  it("adds (2), (3)… when the name is taken, ignoring capitals", async () => {
    const { store, trash } = make({ "Note.md": "first" });
    const a = await trash.moveToTrash("Note");
    await store.createPage("", "note");
    const b = await trash.moveToTrash("note");
    await store.createPage("", "NOTE");

    expect(await trash.restore(a.id)).toBe("Note (2)");
    expect(await trash.restore(b.id)).toBe("note (3)");
    expect(await store.read("Note (2)")).toBe("first");
    expect(await titles(store)).toEqual(["NOTE", "Note (2)", "note (3)"]);
  });

  it("fails with not-found for an unknown id", async () => {
    const { trash } = sample();
    expect(await errorCode(trash.restore("nope"))).toBe("not-found");
  });
});

describe("deleteForever and emptyTrash", () => {
  it("deleteForever removes one item and all its files", async () => {
    const { fs, trash } = sample();
    const work = await trash.moveToTrash("Work");
    await trash.moveToTrash("home");
    await trash.deleteForever(work.id);
    expect((await trash.list()).map((i) => i.title)).toEqual(["home"]);
    expect(Object.keys(fs.snapshot()).some((k) => k.startsWith(`.trash/${work.id}`))).toBe(false);
  });

  it("deleteForever fails with not-found for an unknown id", async () => {
    const { trash } = sample();
    expect(await errorCode(trash.deleteForever("nope"))).toBe("not-found");
  });

  it("emptyTrash removes everything in .trash, broken folders too", async () => {
    const { fs, trash } = make({ "A.md": "", "keep.md": "", ".trash/old/junk.txt": "" });
    await trash.moveToTrash("A");
    await trash.emptyTrash();
    expect(fs.snapshot()).toEqual({ "keep.md": "" });
  });

  it("emptyTrash does nothing when there is no trash", async () => {
    const { fs, trash } = make({ "A.md": "" });
    await trash.emptyTrash();
    expect(fs.snapshot()).toEqual({ "A.md": "" });
  });
});

describe("purgeExpired", () => {
  it(`removes items deleted ${TRASH_DAYS} or more days ago and returns how many`, async () => {
    const { c, trash } = sample();
    expect(TRASH_DAYS).toBe(30);
    await trash.moveToTrash("home");
    c.advance(DAY);
    await trash.moveToTrash("Archive");
    c.advance(29 * DAY); // home: 30 days, Archive: 29 days

    expect(await trash.purgeExpired()).toBe(1);
    expect((await trash.list()).map((i) => i.title)).toEqual(["Archive"]);

    c.advance(DAY - 1);
    expect(await trash.purgeExpired()).toBe(0);
    c.advance(1);
    expect(await trash.purgeExpired()).toBe(1);
    expect(await trash.list()).toEqual([]);
  });

  it("leaves broken folders and items dated in the future alone", async () => {
    const future = JSON.stringify({
      title: "F",
      originalPath: "F",
      deletedAt: new Date(T0.getTime() + 5 * DAY).toISOString(),
      subPageCount: 0,
    });
    const { fs, c, trash } = make({
      ".trash/broken/X.md": "",
      ".trash/f/.item.json": future,
      ".trash/f/F.md": "",
    });
    c.advance(100 * DAY);
    expect(await trash.purgeExpired()).toBe(1); // f is now 95 days old
    expect(fs.snapshot()).toEqual({ ".trash/broken/X.md": "" });

    const { trash: t2 } = make({ ".trash/f/.item.json": future, ".trash/f/F.md": "" });
    expect(await t2.purgeExpired()).toBe(0);
  });
});

describe("describeTrashItem", () => {
  const item = (over: Partial<TrashItem>): TrashItem => ({
    id: "x",
    title: "T",
    originalPath: "T",
    deletedAt: T0.toISOString(),
    subPageCount: 0,
    ...over,
  });
  const at = (ms: number) => new Date(T0.getTime() + ms);

  it("shows sub-pages, where it was and the days left", () => {
    expect(describeTrashItem(item({}), T0)).toBe("30 days left");
    expect(describeTrashItem(item({ originalPath: "Work/T", subPageCount: 1 }), T0)).toBe(
      "1 sub-page · from Work · 30 days left",
    );
    expect(describeTrashItem(item({ originalPath: "A/B/T", subPageCount: 3 }), at(DAY))).toBe(
      "3 sub-pages · from A › B · 29 days left",
    );
  });

  it("rounds days left up and says when it is about to go", () => {
    expect(describeTrashItem(item({}), at(DAY / 2))).toBe("30 days left");
    expect(describeTrashItem(item({}), at(29.5 * DAY))).toBe("1 day left");
    expect(describeTrashItem(item({}), at(30 * DAY - 60_000))).toBe("1 day left");
    expect(describeTrashItem(item({}), at(30 * DAY))).toBe("Deleted soon");
    expect(describeTrashItem(item({}), at(40 * DAY))).toBe("Deleted soon");
  });
});
