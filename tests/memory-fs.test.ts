import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";

const names = (entries: { name: string; kind: string }[]) =>
  entries.map((e) => `${e.name}:${e.kind}`).sort();

describe("MemoryFileSystem", () => {
  it("round-trips the constructor format through snapshot", () => {
    const files = { "a.md": "hello", "dir/b.md": "x", "empty/": "" };
    expect(new MemoryFileSystem(files).snapshot()).toEqual(files);
  });

  it("starts empty", () => {
    expect(new MemoryFileSystem().snapshot()).toEqual({});
  });

  it("lists direct children only", async () => {
    const fs = new MemoryFileSystem({ "a.md": "", "dir/b.md": "", "dir/sub/c.md": "", "empty/": "" });
    expect(names(await fs.list(""))).toEqual(["a.md:file", "dir:dir", "empty:dir"]);
    expect(names(await fs.list("dir"))).toEqual(["b.md:file", "sub:dir"]);
    expect(await fs.list("empty")).toEqual([]);
    expect(await fs.list("missing")).toEqual([]);
  });

  it("reports what exists", async () => {
    const fs = new MemoryFileSystem({ "dir/b.md": "", "empty/": "" });
    expect(await fs.exists("")).toBe("dir");
    expect(await fs.exists("dir")).toBe("dir");
    expect(await fs.exists("empty")).toBe("dir");
    expect(await fs.exists("dir/b.md")).toBe("file");
    expect(await fs.exists("nope")).toBeNull();
    expect(await fs.exists("DIR")).toBeNull(); // case-sensitive
  });

  it("reads and writes text, creating parent folders", async () => {
    const fs = new MemoryFileSystem();
    await fs.writeText("x/y/z.md", "Phở 🍜");
    expect(await fs.readText("x/y/z.md")).toBe("Phở 🍜");
    expect(await fs.exists("x/y")).toBe("dir");
    await fs.writeText("x/y/z.md", "new");
    expect(fs.snapshot()).toEqual({ "x/y/z.md": "new" });
  });

  it("writing into an empty folder makes it non-empty", async () => {
    const fs = new MemoryFileSystem({ "empty/": "" });
    await fs.writeText("empty/a.md", "");
    expect(fs.snapshot()).toEqual({ "empty/a.md": "" });
  });

  it("throws when reading a missing file", async () => {
    await expect(new MemoryFileSystem().readText("nope.md")).rejects.toThrow();
  });

  it("renames a file, creating the target's parent folders", async () => {
    const fs = new MemoryFileSystem({ "a.md": "A" });
    await fs.rename("a.md", "new/dir/b.md");
    expect(fs.snapshot()).toEqual({ "new/dir/b.md": "A" });
  });

  it("renames a whole folder with its contents", async () => {
    const fs = new MemoryFileSystem({ "dir/b.md": "B", "dir/sub/c.md": "C", "dir/e/": "", "dirt.md": "T" });
    await fs.rename("dir", "moved/dir2");
    expect(fs.snapshot()).toEqual({
      "moved/dir2/b.md": "B",
      "moved/dir2/sub/c.md": "C",
      "moved/dir2/e/": "",
      "dirt.md": "T",
    });
  });

  it("allows a rename that only changes capitals", async () => {
    const fs = new MemoryFileSystem({ "work.md": "", "work/a.md": "" });
    await fs.rename("work.md", "Work.md");
    await fs.rename("work", "Work");
    expect(fs.snapshot()).toEqual({ "Work.md": "", "Work/a.md": "" });
  });

  it("refuses to rename onto something that exists", async () => {
    const fs = new MemoryFileSystem({ "a.md": "A", "b.md": "B", "d/x.md": "" });
    await expect(fs.rename("a.md", "b.md")).rejects.toThrow();
    await expect(fs.rename("a.md", "d")).rejects.toThrow();
    expect(fs.snapshot()).toEqual({ "a.md": "A", "b.md": "B", "d/x.md": "" });
  });

  it("refuses to rename something missing", async () => {
    await expect(new MemoryFileSystem().rename("a.md", "b.md")).rejects.toThrow();
  });

  it("removes a file and leaves its folder", async () => {
    const fs = new MemoryFileSystem({ "d/a.md": "" });
    await fs.remove("d/a.md");
    expect(fs.snapshot()).toEqual({ "d/": "" });
  });

  it("removes an empty folder", async () => {
    const fs = new MemoryFileSystem({ "d/": "", "a.md": "" });
    await fs.remove("d");
    expect(fs.snapshot()).toEqual({ "a.md": "" });
  });

  it("refuses to remove a folder that is not empty, or something missing", async () => {
    const fs = new MemoryFileSystem({ "d/a.md": "" });
    await expect(fs.remove("d")).rejects.toThrow();
    await expect(fs.remove("nope")).rejects.toThrow();
    expect(fs.snapshot()).toEqual({ "d/a.md": "" });
  });
});
