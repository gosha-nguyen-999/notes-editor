import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageError } from "../src/core/pages";
import { Trash } from "../src/core/trash";

// Trash items arrive through sync too, so their .item.json may have been edited anywhere.
const item = (id: string, title: string, originalPath: string) => ({
  [`.trash/${id}/.item.json`]: JSON.stringify({ title, originalPath, deletedAt: "2026-12-01T10:00:00.000Z", subPageCount: 0 }),
  [`.trash/${id}/${title}.md`]: "text",
});

describe("Trash items from other devices", () => {
  const fs = new MemoryFileSystem({
    ...item("good", "Notes", "Work/Notes"),
    ...item("top", "Ideas", "Ideas"),
    ...item("slash", "a/b", "a/b"),
    ...item("dot", ".hidden", ".hidden"),
    ...item("reserved", "CON", "CON"),
    ...item("spaces", "Notes ", "Notes "),
    ...item("updir", "Notes", "../Notes"),
    ...item("emptypart", "Notes", "Work//Notes"),
    ...item("dotpart", "Notes", ".git/Notes"),
    ...item("mismatch", "Notes", "Work/Other"),
  });
  const trash = new Trash(fs, () => new Date("2026-12-02T10:00:00.000Z"));

  it("lists only items whose title is a valid page name and whose original path is a valid page path ending in it", async () => {
    expect((await trash.list()).map((i) => i.id).sort()).toEqual(["good", "top"]);
  });

  it("refuses to restore an invalid item", async () => {
    await expect(trash.restore("updir")).rejects.toBeInstanceOf(PageError);
    await expect(trash.restore("slash")).rejects.toBeInstanceOf(PageError);
  });

  it("still restores a valid one", async () => {
    expect(await trash.restore("top")).toBe("Ideas");
    expect(fs.snapshot()["Ideas.md"]).toBe("text");
  });
});
