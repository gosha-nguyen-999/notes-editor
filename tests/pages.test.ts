import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageError, PageStore, type TreeNode } from "../src/core/pages";

const make = (files: Record<string, string>) => {
  const fs = new MemoryFileSystem(files);
  return { fs, store: new PageStore(fs) };
};

// A compact view of the tree: "name" for a page with a file, "name*" for folder-only.
type Shape = string | [string, Shape[]];
const shape = (nodes: TreeNode[]): Shape[] =>
  nodes.map((n) => {
    const label = n.hasFile ? n.name : `${n.name}*`;
    return n.children.length ? [label, shape(n.children)] : label;
  });

const sample = () =>
  make({
    "Work.md": "work",
    "Work/Week 10.md": "w10",
    "Work/Week 2.md": "w2",
    "home.md": "home",
    "Archive/Old.md": "old",
  });

describe("listTree", () => {
  it("builds the tree with natural, case-insensitive order", async () => {
    const { store } = sample();
    expect(shape(await store.listTree())).toEqual([
      ["Archive*", ["Old"]],
      "home",
      ["Work", ["Week 2", "Week 10"]],
    ]);
  });

  it("gives names, paths and hasFile", async () => {
    const { store } = make({ "A/B.md": "", "A/B/C.md": "" });
    expect(await store.listTree()).toEqual([
      {
        name: "A",
        path: "A",
        hasFile: false,
        children: [
          {
            name: "B",
            path: "A/B",
            hasFile: true,
            children: [{ name: "C", path: "A/B/C", hasFile: true, children: [] }],
          },
        ],
      },
    ]);
  });

  it("skips dot names, non-.md files and folders without pages", async () => {
    const { store } = make({
      "Note.md": "",
      "readme.txt": "",
      "Note.MD.bak": "",
      ".notes-editor/settings.json": "{}",
      ".trash/Gone.md": "",
      ".hidden.md": "",
      "images/a.png": "x",
      "Empty/": "",
      "Deep/er/still/": "",
      "Note/pic.png": "x",
    });
    expect(shape(await store.listTree())).toEqual(["Note"]);
  });

  it("shows a folder-only page when a page is deep inside it", async () => {
    const { store } = make({ "A/B/C/D.md": "" });
    expect(shape(await store.listTree())).toEqual([["A*", [["B*", [["C*", ["D"]]]]]]]);
  });

  it("is empty for an empty notes folder", async () => {
    expect(await make({}).store.listTree()).toEqual([]);
  });
});

describe("read and write", () => {
  it("reads a page", async () => {
    expect(await sample().store.read("Work/Week 2")).toBe("w2");
  });

  it("reads a folder-only page as empty text", async () => {
    expect(await sample().store.read("Archive")).toBe("");
  });

  it("writes a page", async () => {
    const { fs, store } = sample();
    await store.write("home", "new text");
    expect(fs.snapshot()["home.md"]).toBe("new text");
  });

  it("writing a folder-only page creates its file", async () => {
    const { fs, store } = sample();
    await store.write("Archive", "now a page");
    expect(fs.snapshot()["Archive.md"]).toBe("now a page");
  });

  it("throws not-found for a missing page", async () => {
    const { store } = sample();
    await expect(store.read("Nope")).rejects.toBeInstanceOf(PageError);
    await expect(store.read("Nope")).rejects.toMatchObject({ code: "not-found" });
    await expect(store.read("Work/Nope")).rejects.toMatchObject({ code: "not-found" });
    await expect(store.write("Nope", "x")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("createPage", () => {
  it("creates a top-level page", async () => {
    const { fs, store } = sample();
    expect(await store.createPage("", "Ideas")).toBe("Ideas");
    expect(fs.snapshot()["Ideas.md"]).toBe("");
  });

  it("creates the parent's folder for the first child", async () => {
    const { fs, store } = sample();
    expect(await store.createPage("home", "Sub")).toBe("home/Sub");
    expect(fs.snapshot()["home/Sub.md"]).toBe("");
  });

  it("creates under a folder-only page", async () => {
    const { fs, store } = sample();
    expect(await store.createPage("Archive", "New")).toBe("Archive/New");
    expect(fs.snapshot()["Archive/New.md"]).toBe("");
    expect(fs.snapshot()["Archive.md"]).toBeUndefined();
  });

  it("uses the cleaned name", async () => {
    const { fs, store } = sample();
    expect(await store.createPage("", "Plans. ")).toBe("Plans");
    expect(await store.createPage("", "a".repeat(300))).toBe("a".repeat(252));
    expect(fs.snapshot()["a".repeat(252) + ".md"]).toBe("");
  });

  it("stores names in NFC", async () => {
    const { fs, store } = sample();
    const nfd = "Việt".normalize("NFD");
    expect(await store.createPage("", nfd)).toBe("Việt".normalize("NFC"));
    expect(fs.snapshot()["Việt".normalize("NFC") + ".md"]).toBe("");
  });

  it("rejects an invalid name", async () => {
    const { fs, store } = sample();
    const before = fs.snapshot();
    await expect(store.createPage("", "a:b")).rejects.toMatchObject({
      code: "invalid-name",
      nameError: "forbidden-char",
      char: ":",
    });
    await expect(store.createPage("", "  ")).rejects.toMatchObject({ code: "invalid-name", nameError: "empty" });
    await expect(store.createPage("", "CON")).rejects.toMatchObject({ code: "invalid-name", nameError: "reserved" });
    expect(fs.snapshot()).toEqual(before);
  });

  it("rejects a clash with a sibling, ignoring capitals", async () => {
    const { store } = sample();
    await expect(store.createPage("Work", "week 2")).rejects.toMatchObject({ code: "clash", clashWith: "Week 2" });
  });

  it("rejects a clash with a folder-only sibling", async () => {
    const { store } = sample();
    await expect(store.createPage("", "archive")).rejects.toMatchObject({ code: "clash", clashWith: "Archive" });
  });

  it("allows the same name under a different parent", async () => {
    const { store } = sample();
    expect(await store.createPage("home", "Week 2")).toBe("home/Week 2");
  });

  it("throws not-found for a missing parent", async () => {
    const { store } = sample();
    await expect(store.createPage("Nope", "X")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("rename", () => {
  it("renames a page with its children", async () => {
    const { fs, store } = sample();
    expect(await store.rename("Work", "Job")).toBe("Job");
    expect(fs.snapshot()).toEqual({
      "Job.md": "work",
      "Job/Week 10.md": "w10",
      "Job/Week 2.md": "w2",
      "home.md": "home",
      "Archive/Old.md": "old",
    });
  });

  it("renames a nested page without children", async () => {
    const { fs, store } = sample();
    expect(await store.rename("Work/Week 2", "Week 3")).toBe("Work/Week 3");
    expect(fs.snapshot()["Work/Week 3.md"]).toBe("w2");
    expect(fs.snapshot()["Work/Week 2.md"]).toBeUndefined();
  });

  it("renames a folder-only page without creating a file", async () => {
    const { fs, store } = sample();
    expect(await store.rename("Archive", "Old stuff")).toBe("Old stuff");
    expect(fs.snapshot()["Old stuff/Old.md"]).toBe("old");
    expect(fs.snapshot()["Old stuff.md"]).toBeUndefined();
    expect(await fs.exists("Archive")).toBeNull();
  });

  it("allows changing only capitals", async () => {
    const { fs, store } = sample();
    expect(await store.rename("Work", "WORK")).toBe("WORK");
    expect(fs.snapshot()["WORK.md"]).toBe("work");
    expect(fs.snapshot()["WORK/Week 2.md"]).toBe("w2");
  });

  it("does nothing for the same name", async () => {
    const { fs, store } = sample();
    const before = fs.snapshot();
    expect(await store.rename("Work", "Work")).toBe("Work");
    expect(fs.snapshot()).toEqual(before);
  });

  it("uses the cleaned name", async () => {
    const { store } = sample();
    expect(await store.rename("home", "Home. ")).toBe("Home");
  });

  it("rejects a clash and an invalid name", async () => {
    const { fs, store } = sample();
    const before = fs.snapshot();
    await expect(store.rename("home", "work")).rejects.toMatchObject({ code: "clash", clashWith: "Work" });
    await expect(store.rename("home", ".x")).rejects.toMatchObject({
      code: "invalid-name",
      nameError: "leading-dot",
    });
    expect(fs.snapshot()).toEqual(before);
  });

  it("throws not-found for a missing page", async () => {
    await expect(sample().store.rename("Nope", "X")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("move", () => {
  it("moves a page under another page, creating the folder", async () => {
    const { fs, store } = sample();
    expect(await store.move("home", "Work")).toBe("Work/home");
    expect(fs.snapshot()["Work/home.md"]).toBe("home");
    expect(fs.snapshot()["home.md"]).toBeUndefined();
  });

  it("moves a page with its children", async () => {
    const { fs, store } = sample();
    expect(await store.move("Work", "home")).toBe("home/Work");
    expect(fs.snapshot()).toEqual({
      "home.md": "home",
      "home/Work.md": "work",
      "home/Work/Week 10.md": "w10",
      "home/Work/Week 2.md": "w2",
      "Archive/Old.md": "old",
    });
  });

  it("moves to the top level and keeps a folder that still has children", async () => {
    const { fs, store } = sample();
    expect(await store.move("Work/Week 2", "")).toBe("Week 2");
    expect(fs.snapshot()["Week 2.md"]).toBe("w2");
    expect(fs.snapshot()["Work/Week 10.md"]).toBe("w10");
  });

  it("removes the old parent's folder with its last child", async () => {
    const { fs, store } = make({ "A.md": "a", "A/B.md": "b" });
    await store.move("A/B", "");
    expect(fs.snapshot()).toEqual({ "A.md": "a", "B.md": "b" });
  });

  it("keeps the old parent's folder if other files are left in it", async () => {
    const { fs, store } = make({ "A.md": "a", "A/B.md": "b", "A/pic.png": "x" });
    await store.move("A/B", "");
    expect(fs.snapshot()).toEqual({ "A.md": "a", "B.md": "b", "A/pic.png": "x" });
  });

  it("never removes a folder-only parent's folder", async () => {
    const { fs, store } = make({ "F/B.md": "b" });
    await store.move("F/B", "");
    expect(fs.snapshot()).toEqual({ "F/": "", "B.md": "b" });
  });

  it("moves a folder-only page", async () => {
    const { fs, store } = sample();
    expect(await store.move("Archive", "home")).toBe("home/Archive");
    expect(fs.snapshot()["home/Archive/Old.md"]).toBe("old");
    expect(await fs.exists("Archive")).toBeNull();
  });

  it("blocks moving a page into itself or its children", async () => {
    const { fs, store } = sample();
    const before = fs.snapshot();
    await expect(store.move("Work", "Work")).rejects.toMatchObject({ code: "into-itself" });
    await expect(store.move("Work", "Work/Week 2")).rejects.toMatchObject({ code: "into-itself" });
    expect(fs.snapshot()).toEqual(before);
  });

  it("allows moving into a page whose name starts the same", async () => {
    const { fs, store } = make({ "Work.md": "", "Workshop.md": "" });
    expect(await store.move("Work", "Workshop")).toBe("Workshop/Work");
    expect(fs.snapshot()).toEqual({ "Workshop.md": "", "Workshop/Work.md": "" });
  });

  it("does nothing when moving to the current parent", async () => {
    const { fs, store } = sample();
    const before = fs.snapshot();
    expect(await store.move("Work/Week 2", "Work")).toBe("Work/Week 2");
    expect(await store.move("home", "")).toBe("home");
    expect(fs.snapshot()).toEqual(before);
  });

  it("rejects a name clash at the target", async () => {
    const { fs, store } = make({ "A.md": "", "B.md": "", "B/a.md": "" });
    await expect(store.move("A", "B")).rejects.toMatchObject({ code: "clash", clashWith: "a" });
    expect(fs.snapshot()).toEqual({ "A.md": "", "B.md": "", "B/a.md": "" });
  });

  it("throws not-found for a missing page or target", async () => {
    const { store } = sample();
    await expect(store.move("Nope", "")).rejects.toMatchObject({ code: "not-found" });
    await expect(store.move("home", "Nope")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("deletePage", () => {
  it("deletes a page with its children", async () => {
    const { fs, store } = sample();
    await store.deletePage("Work");
    expect(fs.snapshot()).toEqual({ "home.md": "home", "Archive/Old.md": "old" });
  });

  it("removes the parent's folder with its last child", async () => {
    const { fs, store } = make({ "A.md": "a", "A/B.md": "b" });
    await store.deletePage("A/B");
    expect(fs.snapshot()).toEqual({ "A.md": "a" });
  });

  it("leaves files that aren't pages, with their folders", async () => {
    const { fs, store } = make({ "A.md": "", "A/B.md": "", "A/B/C.md": "", "A/B/pic.png": "x", "A/D/E.md": "" });
    await store.deletePage("A");
    expect(fs.snapshot()).toEqual({ "A/B/pic.png": "x" });
  });

  it("deletes a folder-only page's pages but keeps the parent rule", async () => {
    const { fs, store } = make({ "F/G/H.md": "", "F/x.md": "" });
    await store.deletePage("F/G");
    expect(fs.snapshot()).toEqual({ "F/x.md": "" });
  });

  it("throws not-found for a missing page", async () => {
    await expect(sample().store.deletePage("Nope")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("fixMissingPages", () => {
  it("creates an empty file for each folder-only page, parents first", async () => {
    const { fs, store } = make({ "A/B/C/D.md": "d", "Work.md": "w", "Work/X/Y.md": "y" });
    expect(await store.fixMissingPages()).toEqual(["A", "A/B", "A/B/C", "Work/X"]);
    expect(fs.snapshot()).toEqual({
      "A.md": "",
      "A/B.md": "",
      "A/B/C.md": "",
      "A/B/C/D.md": "d",
      "Work.md": "w",
      "Work/X.md": "",
      "Work/X/Y.md": "y",
    });
    expect(shape(await store.listTree())).toEqual([
      ["A", [["B", [["C", ["D"]]]]]],
      ["Work", [["X", ["Y"]]]],
    ]);
  });

  it("leaves folders without pages, and dot folders, alone", async () => {
    const files = {
      "Note.md": "",
      "images/a.png": "x",
      "Empty/": "",
      ".trash/Gone/Old.md": "",
      ".notes-editor/settings.json": "{}",
    };
    const { fs, store } = make(files);
    expect(await store.fixMissingPages()).toEqual([]);
    expect(fs.snapshot()).toEqual(files);
  });

  it("does nothing when every page has its file", async () => {
    const { fs, store } = make({ "Work.md": "w", "Work/Week 2.md": "w2" });
    expect(await store.fixMissingPages()).toEqual([]);
    expect(fs.snapshot()).toEqual({ "Work.md": "w", "Work/Week 2.md": "w2" });
  });

  it("listTree alone never writes", async () => {
    const { fs, store } = make({ "A/B.md": "" });
    await store.listTree();
    expect(fs.snapshot()).toEqual({ "A/B.md": "" });
  });
});
