import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import {
  findPageLinks,
  formatPageLink,
  remapPageLinks,
  unwrapPageLink,
} from "../src/core/page-links";
import { PageStore } from "../src/core/pages";

const make = (files: Record<string, string>) => {
  const fs = new MemoryFileSystem(files);
  return { fs, store: new PageStore(fs) };
};

describe("findPageLinks", () => {
  it("finds top-level and nested page links with offsets and short displayText", () => {
    const text = "See [[home]] and [[Work/Week 2]] today.";
    expect(findPageLinks(text)).toEqual([
      {
        from: 4,
        to: 12,
        target: "home",
        label: null,
        displayText: "home",
      },
      {
        from: 17,
        to: 32,
        target: "Work/Week 2",
        label: null,
        displayText: "Week 2",
      },
    ]);
  });

  it("reads custom labels after the first pipe and ignores a blank pipe", () => {
    const text = "Read [[Work/Week 2|Sprint plan]], [[Work/Week 2|A | B]] and [[Work/Week 2|   ]].";
    expect(findPageLinks(text)).toEqual([
      {
        from: 5,
        to: 32,
        target: "Work/Week 2",
        label: "Sprint plan",
        displayText: "Sprint plan",
      },
      {
        from: 34,
        to: 55,
        target: "Work/Week 2",
        label: "A | B",
        displayText: "A | B",
      },
      {
        from: 60,
        to: 79,
        target: "Work/Week 2",
        label: null,
        displayText: "Week 2",
      },
    ]);
  });

  it("normalises target and label to NFC and trims whitespace around segments", () => {
    const nfd = "[[ Ho\u0300a / Tu\u00e2\u0300n 2 | K\u00ea\u0301 hoa\u0323ch ]]";
    expect(findPageLinks(nfd)).toEqual([
      {
        from: 0,
        to: nfd.length,
        target: "H\u00f2a/Tu\u1ea7n 2",
        label: "K\u1ebf ho\u1ea1ch",
        displayText: "K\u1ebf ho\u1ea1ch",
      },
    ]);
  });

  it("finds links inside deeply indented list items", () => {
    const text = "- Parent\n    - Child [[Work/Week 2]]\n        - Deep [[home]]";
    expect(findPageLinks(text).map((l) => l.target)).toEqual(["Work/Week 2", "home"]);
  });

  it("skips fenced code blocks and inline code spans, but keeps links after unmatched backticks", () => {
    const text = [
      "Inline `[[skip-1]]` and `` `[[skip-2]]` `` and real [[keep-1]].",
      "Unmatched ` backtick then [[keep-2]].",
      "```md",
      "[[skip-fenced-1]]",
      "```",
      "   ~~~",
      "[[skip-fenced-2]]",
      "   ~~~",
      "After [[keep-3]].",
    ].join("\n");

    expect(findPageLinks(text).map((l) => l.target)).toEqual(["keep-1", "keep-2", "keep-3"]);
  });

  it("respects backslash escapes and ignores ![[embeds]]", () => {
    const text = "Escaped \\[[skip-esc]] vs literal slash \\\\[[keep-slash]], embed ![[pic.png]] vs \\![[keep-bang]].";
    expect(findPageLinks(text).map((l) => l.target)).toEqual(["keep-slash", "keep-bang"]);
  });

  it("skips empty or malformed targets, newlines, and recovers after an unclosed [[", () => {
    const text = [
      "[[]] [[   ]] [[/Work]] [[Work/]] [[Work//Week 2]] [[|Label]]",
      "[[broken",
      "across lines]]",
      "Half [[unclosed and then [[Work/Week 2]] ok.",
    ].join("\n");

    expect(findPageLinks(text)).toEqual([
      {
        from: text.lastIndexOf("[[Work/Week 2]]"),
        to: text.lastIndexOf("[[Work/Week 2]]") + "[[Work/Week 2]]".length,
        target: "Work/Week 2",
        label: null,
        displayText: "Week 2",
      },
    ]);
  });
});

describe("formatPageLink and unwrapPageLink", () => {
  it("formats with and without a custom label in NFC", () => {
    expect(formatPageLink("Work/Week 2")).toBe("[[Work/Week 2]]");
    expect(formatPageLink("Work/Week 2", null)).toBe("[[Work/Week 2]]");
    expect(formatPageLink("Work/Week 2", "   ")).toBe("[[Work/Week 2]]");
    expect(formatPageLink("Ho\u0300a/Week 2", " Tu\u00e2\u0300n 2 ")).toBe(
      "[[H\u00f2a/Week 2|Tu\u1ea7n 2]]",
    );
  });

  it("unwraps a link to its displayText", () => {
    const links = findPageLinks("[[Work/Week 2]] and [[Work/Week 2|Sprint]]");
    expect(unwrapPageLink(links[0])).toBe("Week 2");
    expect(unwrapPageLink(links[1])).toBe("Sprint");
  });
});

describe("remapPageLinks", () => {
  it("rewrites exact and descendant targets while keeping custom labels and ignoring Workshop", () => {
    const text = [
      "Root [[Work]] and [[Work|My job]].",
      "Child [[Work/Week 2]] and [[Work/Week 2/Mon|Monday]].",
      "Other [[Workshop]] and [[Workshop/Week 2]] and [[home]].",
    ].join("\n");

    expect(remapPageLinks(text, "Work", "Archive/Work")).toBe(
      [
        "Root [[Archive/Work]] and [[Archive/Work|My job]].",
        "Child [[Archive/Work/Week 2]] and [[Archive/Work/Week 2/Mon|Monday]].",
        "Other [[Workshop]] and [[Workshop/Week 2]] and [[home]].",
      ].join("\n"),
    );
  });

  it("matches case-insensitively and in NFC, including capital-only renames", () => {
    expect(remapPageLinks("See [[work/Week 2|plan]].", "Work", "Job")).toBe(
      "See [[Job/Week 2|plan]].",
    );
    expect(remapPageLinks("See [[Work/Week 2]].", "Work", "WORK")).toBe(
      "See [[WORK/Week 2]].",
    );
    expect(remapPageLinks("See [[Ho\u0300a/Note]].", "H\u00f2a", "M\u1edbi")).toBe(
      "See [[M\u1edbi/Note]].",
    );
  });

  it("leaves code blocks, inline code, escapes and embeds untouched", () => {
    const text = "Keep `[[Work]]`, \\[[Work]], ![[Work]]\n```\n[[Work]]\n```\nUpdate [[Work]].";
    expect(remapPageLinks(text, "Work", "Job")).toBe(
      "Keep `[[Work]]`, \\[[Work]], ![[Work]]\n```\n[[Work]]\n```\nUpdate [[Job]].",
    );
  });

  it("returns text unchanged when fromPath or toPath is empty", () => {
    expect(remapPageLinks("[[Work]]", "", "Job")).toBe("[[Work]]");
    expect(remapPageLinks("[[Work]]", "Work", "")).toBe("[[Work]]");
  });
});

describe("PageStore rename and move update [[Page links]]", () => {
  it("updates links across all pages (including the renamed page itself) on rename", async () => {
    const { fs, store } = make({
      "home.md": "Go to [[Work/Week 2]] or [[Work/Week 2|current sprint]].",
      "Work.md": "Sub: [[Work/Week 2]].",
      "Work/Week 2.md": "Self [[Work/Week 2]] and sibling [[Work/Week 10]].",
      "Work/Week 10.md": "Back to [[Work/Week 2]].",
    });

    await store.rename("Work/Week 2", "Week 3");

    expect(fs.snapshot()).toEqual({
      "home.md": "Go to [[Work/Week 3]] or [[Work/Week 3|current sprint]].",
      "Work.md": "Sub: [[Work/Week 3]].",
      "Work/Week 3.md": "Self [[Work/Week 3]] and sibling [[Work/Week 10]].",
      "Work/Week 10.md": "Back to [[Work/Week 3]].",
    });
  });

  it("updates parent and descendant links when renaming a parent page", async () => {
    const { fs, store } = make({
      "home.md": "Parent [[Work]] and child [[Work/Week 2/Mon|Monday]].",
      "Work.md": "Child [[Work/Week 2]].",
      "Work/Week 2.md": "Up to [[Work]].",
      "Work/Week 2/Mon.md": "Root [[home]].",
    });

    await store.rename("Work", "Projects");

    expect(fs.snapshot()).toEqual({
      "home.md": "Parent [[Projects]] and child [[Projects/Week 2/Mon|Monday]].",
      "Projects.md": "Child [[Projects/Week 2]].",
      "Projects/Week 2.md": "Up to [[Projects]].",
      "Projects/Week 2/Mon.md": "Root [[home]].",
    });
  });

  it("updates links across all pages when moving a page or subtree", async () => {
    const { fs, store } = make({
      "home.md": "See [[Work]] and [[Work/Week 2]].",
      "Archive.md": "Archive root.",
      "Work.md": "Inside [[Work/Week 2]].",
      "Work/Week 2.md": "Parent [[Work]].",
    });

    await store.move("Work", "Archive");

    expect(fs.snapshot()).toEqual({
      "home.md": "See [[Archive/Work]] and [[Archive/Work/Week 2]].",
      "Archive.md": "Archive root.",
      "Archive/Work.md": "Inside [[Archive/Work/Week 2]].",
      "Archive/Work/Week 2.md": "Parent [[Archive/Work]].",
    });
  });

  it("does not write to pages whose text has no matching link", async () => {
    const fs = new MemoryFileSystem({
      "home.md": "Links to [[Work/Week 2]].",
      "Unrelated.md": "Links to [[Other]] and `[[Work/Week 2]]`.",
      "Work/Week 2.md": "Plain text.",
    });
    const writes: string[] = [];
    const origWrite = fs.writeText.bind(fs);
    fs.writeText = async (path: string, text: string) => {
      writes.push(path);
      return origWrite(path, text);
    };

    const store = new PageStore(fs);
    await store.rename("Work/Week 2", "Week 3");

    expect(writes).toEqual(["home.md"]);
  });
});

describe("PageStore.duplicate with includeSubPages and [[Page links]]", () => {
  it("with sub-pages (default): remaps internal subtree links in the copy and keeps external links", async () => {
    const { fs, store } = make({
      "home.md": "Points to [[Work/Week 2]].",
      "Work.md": "Overview of [[Work]] -> [[Work/Week 2|Sprint]] and external [[home]].",
      "Work/Week 2.md": "Back to [[Work]], peer [[Work/Week 10]], outside [[home]].",
      "Work/Week 10.md": "Prev [[Work/Week 2]].",
    });

    expect(await store.duplicate("Work")).toBe("Work copy");

    const snap = fs.snapshot();
    // Originals untouched
    expect(snap["home.md"]).toBe("Points to [[Work/Week 2]].");
    expect(snap["Work.md"]).toBe(
      "Overview of [[Work]] -> [[Work/Week 2|Sprint]] and external [[home]].",
    );
    expect(snap["Work/Week 2.md"]).toBe(
      "Back to [[Work]], peer [[Work/Week 10]], outside [[home]].",
    );

    // Copies have internal subtree links remapped, external links preserved
    expect(snap["Work copy.md"]).toBe(
      "Overview of [[Work copy]] -> [[Work copy/Week 2|Sprint]] and external [[home]].",
    );
    expect(snap["Work copy/Week 2.md"]).toBe(
      "Back to [[Work copy]], peer [[Work copy/Week 10]], outside [[home]].",
    );
    expect(snap["Work copy/Week 10.md"]).toBe("Prev [[Work copy/Week 2]].");
  });

  it("with includeSubPages: false: copies only the root page and leaves all [[links]] pointing to originals", async () => {
    const { fs, store } = make({
      "Work.md": "Overview of [[Work]] -> [[Work/Week 2|Sprint]] and [[home]].",
      "Work/Week 2.md": "w2",
      "Work/Week 2/Mon.md": "mon",
      "home.md": "h",
    });

    expect(await store.duplicate("Work", { includeSubPages: false })).toBe("Work copy");

    expect(fs.snapshot()).toEqual({
      "Work.md": "Overview of [[Work]] -> [[Work/Week 2|Sprint]] and [[home]].",
      "Work/Week 2.md": "w2",
      "Work/Week 2/Mon.md": "mon",
      "home.md": "h",
      "Work copy.md": "Overview of [[Work]] -> [[Work/Week 2|Sprint]] and [[home]].",
    });
  });

  it("with includeSubPages: false on a folder-only page: creates an empty root copy with no children", async () => {
    const { fs, store } = make({ "Archive/Old.md": "old" });
    expect(await store.duplicate("Archive", { includeSubPages: false })).toBe("Archive copy");
    expect(fs.snapshot()).toEqual({
      "Archive/Old.md": "old",
      "Archive copy.md": "",
    });
  });
});
