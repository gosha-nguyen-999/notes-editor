import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { cleanPageName, copyName, MAX_NAME_BYTES } from "../src/core/names";
import { PageError, PageStore } from "../src/core/pages";

const bytes = (s: string) => new TextEncoder().encode(s).length;

const make = (files: Record<string, string>) => {
  const fs = new MemoryFileSystem(files);
  return { fs, store: new PageStore(fs) };
};

describe("copyName", () => {
  it("adds ' copy' when nothing clashes", () => {
    expect(copyName("Week 2", ["Week 2", "Week 10"])).toBe("Week 2 copy");
  });

  it("counts up from 2 when the copy name is taken", () => {
    expect(copyName("Week 2", ["Week 2", "Week 2 copy"])).toBe("Week 2 copy 2");
    expect(copyName("Week 2", ["Week 2", "Week 2 copy", "Week 2 copy 2", "Week 2 copy 3"])).toBe(
      "Week 2 copy 4",
    );
  });

  it("uses the first free number, not the highest", () => {
    expect(copyName("A", ["A", "A copy", "A copy 3"])).toBe("A copy 2");
  });

  it("treats names that differ only by capitals as taken", () => {
    expect(copyName("Plan", ["Plan", "PLAN COPY"])).toBe("Plan copy 2");
  });

  it("compares in NFC", () => {
    const nfd = "Ho\u0300a copy"; // "Hòa copy" in NFD
    expect(copyName("H\u00f2a", ["H\u00f2a", nfd])).toBe("H\u00f2a copy 2");
  });

  it("adds to the full name of a page that is already a copy", () => {
    expect(copyName("Week 2 copy", ["Week 2", "Week 2 copy"])).toBe("Week 2 copy copy");
  });

  it("works with no siblings", () => {
    expect(copyName("Solo", [])).toBe("Solo copy");
  });

  it("keeps the result within the byte limit by trimming the name, never the suffix", () => {
    const long = "\u1ec7".repeat(84); // "ệ" is 3 bytes: 252 bytes, exactly the limit
    expect(bytes(long)).toBe(MAX_NAME_BYTES);

    const first = copyName(long, [long]);
    expect(first.endsWith(" copy")).toBe(true);
    expect(bytes(first)).toBeLessThanOrEqual(MAX_NAME_BYTES);
    expect(first.startsWith("\u1ec7".repeat(80))).toBe(true);

    const second = copyName(long, [long, first]);
    expect(second.endsWith(" copy 2")).toBe(true);
    expect(bytes(second)).toBeLessThanOrEqual(MAX_NAME_BYTES);
  });

  it("trims at a whole character (emoji stay whole)", () => {
    const emoji = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"; // family: one grapheme, 18 bytes
    const long = emoji.repeat(14); // 252 bytes
    const result = copyName(long, [long]);
    expect(result.endsWith(" copy")).toBe(true);
    expect(bytes(result)).toBeLessThanOrEqual(MAX_NAME_BYTES);
    const kept = result.slice(0, -" copy".length);
    expect(kept.length % emoji.length).toBe(0);
  });

  it("removes trailing dots and spaces left by trimming before adding the suffix", () => {
    const long = `${"a".repeat(245)}. .xyz`; // 251 bytes; trimming cuts into ". "
    const result = copyName(long, [long]);
    expect(result).toBe(`${"a".repeat(245)} copy`);
  });

  it("always gives a name that cleanPageName accepts unchanged", () => {
    const names = ["Week 2", "Ho\u0300a b\u00ecnh", "\u1ec7".repeat(84), "b".repeat(252), "Week 2 copy"];
    for (const name of names) {
      const result = copyName(name, [name]);
      const cleaned = cleanPageName(result);
      expect(cleaned.ok).toBe(true);
      if (cleaned.ok) {
        expect(cleaned.name).toBe(result);
        expect(cleaned.trimmed).toBe(false);
      }
    }
  });
});

describe("PageStore.duplicate", () => {
  it("copies a page without sub-pages next to it and returns the new path", async () => {
    const { fs, store } = make({ "Work.md": "work", "Work/Week 2.md": "w2" });
    expect(await store.duplicate("Work/Week 2")).toBe("Work/Week 2 copy");
    expect(fs.snapshot()).toEqual({
      "Work.md": "work",
      "Work/Week 2.md": "w2",
      "Work/Week 2 copy.md": "w2",
    });
  });

  it("copies a top-level page to the top level", async () => {
    const { fs, store } = make({ "home.md": "hi" });
    expect(await store.duplicate("home")).toBe("home copy");
    expect(fs.snapshot()).toEqual({ "home.md": "hi", "home copy.md": "hi" });
  });

  it("copies all sub-pages at every level, with their text", async () => {
    const { fs, store } = make({
      "Work.md": "work",
      "Work/Week 2.md": "w2",
      "Work/Week 2/Mon.md": "mon",
      "Work/Week 10.md": "w10",
      "home.md": "home",
    });
    expect(await store.duplicate("Work")).toBe("Work copy");
    expect(fs.snapshot()).toEqual({
      "Work.md": "work",
      "Work/Week 2.md": "w2",
      "Work/Week 2/Mon.md": "mon",
      "Work/Week 10.md": "w10",
      "home.md": "home",
      "Work copy.md": "work",
      "Work copy/Week 2.md": "w2",
      "Work copy/Week 2/Mon.md": "mon",
      "Work copy/Week 10.md": "w10",
    });
  });

  it("keeps the text exactly, including CRLF, toggles, Vietnamese and emoji", async () => {
    const text =
      "# Ti\u00eau \u0111\u1ec1 \u{1F600}\r\n\r\n<details open>\n<summary>Hi</summary>\n\n- [x] done\n\n</details>\n";
    const { store, fs } = make({ "Note.md": text });
    await store.duplicate("Note");
    expect(await fs.readText("Note copy.md")).toBe(text);
  });

  it("leaves the original untouched", async () => {
    const files = { "A.md": "a", "A/B.md": "b", "A/B/C.md": "c" };
    const { fs, store } = make(files);
    await store.duplicate("A");
    const snap = fs.snapshot();
    for (const [path, text] of Object.entries(files)) {
      expect(snap[path]).toBe(text);
    }
  });

  it("picks the next free copy name", async () => {
    const { store } = make({ "A.md": "", "A copy.md": "", "a COPY 2.md": "" });
    expect(await store.duplicate("A")).toBe("A copy 3");
  });

  it("checks names against folder-only siblings too", async () => {
    const { store } = make({ "A.md": "", "A copy/Child.md": "" });
    expect(await store.duplicate("A")).toBe("A copy 2");
  });

  it("copies only .md files and folders with pages; skips other files and dot names", async () => {
    const { fs, store } = make({
      "A.md": "a",
      "A/B.md": "b",
      "A/pic.png": "x",
      "A/readme.txt": "t",
      "A/.hidden.md": "h",
      "A/.notes-editor/x.json": "{}",
      "A/Empty/": "",
      "A/Assets/pic.png": "x",
      "A/B/notes.pdf": "p",
    });
    await store.duplicate("A");
    const copied = Object.keys(fs.snapshot())
      .filter((p) => p.startsWith("A copy"))
      .sort();
    expect(copied).toEqual(["A copy.md", "A copy/B.md"]);
  });

  it("gives a folder-only page an empty .md in the copy, and copies its children", async () => {
    const { fs, store } = make({ "Archive/Old.md": "old" });
    expect(await store.duplicate("Archive")).toBe("Archive copy");
    const snap = fs.snapshot();
    expect(snap["Archive copy.md"]).toBe("");
    expect(snap["Archive copy/Old.md"]).toBe("old");
    expect(snap["Archive.md"]).toBeUndefined();
  });

  it("gives folder-only pages inside the copy an empty .md too", async () => {
    const { fs, store } = make({ "A.md": "a", "A/B/C.md": "c" });
    await store.duplicate("A");
    const snap = fs.snapshot();
    expect(snap["A copy/B.md"]).toBe("");
    expect(snap["A copy/B/C.md"]).toBe("c");
  });

  it("shows the copy in the tree next to the original", async () => {
    const { store } = make({ "Week 2.md": "", "Week 10.md": "" });
    await store.duplicate("Week 2");
    const names = (await store.listTree()).map((n) => n.name);
    expect(names).toEqual(["Week 2", "Week 2 copy", "Week 10"]);
  });

  it("throws not-found for a missing page and writes nothing", async () => {
    const { fs, store } = make({ "A.md": "a" });
    await expect(store.duplicate("Nope")).rejects.toMatchObject({ code: "not-found" });
    await expect(store.duplicate("Nope")).rejects.toBeInstanceOf(PageError);
    await expect(store.duplicate("")).rejects.toMatchObject({ code: "not-found" });
    expect(fs.snapshot()).toEqual({ "A.md": "a" });
  });

  it("reads everything before writing: a read error leaves no partial copy", async () => {
    const fs = new MemoryFileSystem({ "A.md": "a", "A/B.md": "b", "A/C.md": "c" });
    const failing = new Proxy(fs, {
      get(target, prop, receiver) {
        if (prop === "readText") {
          return async (path: string) => {
            if (path === "A/C.md") throw new Error("disk error");
            return target.readText(path);
          };
        }
        if (prop === "readManyText") return undefined;
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const store = new PageStore(failing);
    await expect(store.duplicate("A")).rejects.toThrow();
    expect(fs.snapshot()).toEqual({ "A.md": "a", "A/B.md": "b", "A/C.md": "c" });
  });

  it("works on a very long name and keeps the copy within the byte limit", async () => {
    const long = "\u1ec7".repeat(84);
    const { fs, store } = make({ [`${long}.md`]: "x", [`${long}/Child.md`]: "c" });
    const copy = await store.duplicate(long);
    expect(bytes(copy)).toBeLessThanOrEqual(MAX_NAME_BYTES);
    expect(copy.endsWith(" copy")).toBe(true);
    expect(await fs.readText(`${copy}.md`)).toBe("x");
    expect(await fs.readText(`${copy}/Child.md`)).toBe("c");
  });
});
