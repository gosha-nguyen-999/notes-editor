import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { zipSync, strToU8 } from "fflate";
import {
  listBackspace,
  listEnter,
  listIndent,
  listOutdent,
  parseListItem,
  type TextState,
} from "../src/editor/lists";
import { checkboxWidgetRange, findCheckboxes } from "../src/editor/checkboxes";
import { setBlockType } from "../src/editor/text-menu";
import { markdownExtension } from "../src/editor/md-style";
import { linkReplacementSpecs } from "../src/editor/links-extension";
import {
  pageLinkReplacementSpecs,
  pageLinksExtension,
} from "../src/editor/page-links-extension";
import { insertImageBlock } from "../src/editor/images-editor";
import { imageReplacementSpecs } from "../src/editor/images-extension";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { importNotionZip } from "../src/core/notion-import";
import type { TreeNode } from "../src/core/pages";

// "|" marks the cursor; "{" and "}" mark a selection.
const parse = (s: string): TextState => {
  if (s.includes("|")) {
    const pos = s.indexOf("|");
    return { doc: s.replace("|", ""), from: pos, to: pos };
  }
  const from = s.indexOf("{");
  const to = s.indexOf("}") - 1;
  return { doc: s.replace("{", "").replace("}", ""), from, to };
};

const show = (r: TextState | null): string | null => {
  if (r === null) return null;
  if (r.from === r.to) return r.doc.slice(0, r.from) + "|" + r.doc.slice(r.from);
  return (
    r.doc.slice(0, r.from) +
    "{" +
    r.doc.slice(r.from, r.to) +
    "}" +
    r.doc.slice(r.to)
  );
};

const TAB = "\t";
const enter = (s: string) => show(listEnter(parse(s), TAB));
const tab = (s: string) => show(listIndent(parse(s), TAB));
const shiftTab = (s: string) => show(listOutdent(parse(s), TAB));
const backspace = (s: string) => show(listBackspace(parse(s), TAB));

describe("Tab indentation for lists & checklists", () => {
  it("parseListItem handles tab-indented and legacy space-indented items", () => {
    expect(parseListItem("\t- sub")).toEqual({
      indent: 1,
      marker: "-",
      checkbox: null,
      contentStart: 3,
      number: null,
      delim: null,
    });
    expect(parseListItem("\t\t- [x] deep")).toEqual({
      indent: 2,
      marker: "-",
      checkbox: "[x]",
      contentStart: 8,
      number: null,
      delim: null,
    });
    expect(parseListItem("\t1. num")).toEqual({
      indent: 1,
      marker: "1.",
      checkbox: null,
      contentStart: 4,
      number: 1,
      delim: ".",
    });
    // Legacy space indentation still works
    expect(parseListItem("  - legacy")).toEqual({
      indent: 2,
      marker: "-",
      checkbox: null,
      contentStart: 4,
      number: null,
      delim: null,
    });
  });

  it("listIndent and listOutdent use \\t and move nested children", () => {
    expect(tab("- a\n- b|")).toBe("- a\n\t- b|");
    expect(tab("- a\n- [ ] b|")).toBe("- a\n\t- [ ] b|");
    expect(tab("- a\n- b|\n\t- c\n- d")).toBe("- a\n\t- b|\n\t\t- c\n- d");
    expect(tab("1. a\n2. b|\n3. c")).toBe("1. a\n\t1. b|\n2. c");
    // Cannot indent deeper than one level below item above
    expect(tab("- a\n\t- b\n\t\t- c|")).toBe(null);

    expect(shiftTab("- a\n\t- b|")).toBe("- a\n- b|");
    expect(shiftTab("- a\n\t- b|\n\t\t- c\n- d")).toBe(
      "- a\n- b|\n\t- c\n- d",
    );
    expect(shiftTab("- a|")).toBe(null);
  });

  it("listOutdent and listBackspace gracefully handle legacy space-indented notes when unit is \\t", () => {
    expect(shiftTab("- a\n  - b|")).toBe("- a\n- b|");
    expect(shiftTab("- a\n    - b|")).toBe("- a\n  - b|");
    expect(backspace("- a\n\t- |b")).toBe("- a\n- |b");
    expect(backspace("- a\n  - |b")).toBe("- a\n- |b");
  });

  it("listEnter preserves \\t on tab-indented items and spaces on legacy items", () => {
    expect(enter("\t- one|")).toBe("\t- one\n\t- |");
    expect(enter("\t- [x] done|")).toBe("\t- [x] done\n\t- [ ] |");
    expect(enter("\t1. a|\n\t2. b")).toBe("\t1. a\n\t2. |\n\t3. b");
    expect(enter("- a\n\t- |")).toBe("- a\n- |");
    expect(enter("- a\n  - |")).toBe("- a\n- |");
    // Legacy space-indented item continues with its own spaces
    expect(enter("  - legacy|")).toBe("  - legacy\n  - |");
  });

  it("checkboxWidgetRange, findCheckboxes, and setBlockType work with \\t indentation", () => {
    const range = checkboxWidgetRange(10, "\t- [ ] nested");
    expect(range).toEqual({
      from: 11,
      to: 16,
      boxFrom: 13,
      checked: false,
    });

    const doc = "- [ ] top\n\t- [x] child\n\t\t- [ ] grandchild";
    const state = EditorState.create({ doc, extensions: [markdownExtension()] });
    const boxes = findCheckboxes(state);
    expect(boxes.map((b) => b.checked)).toEqual([false, true, false]);

    const converted = setBlockType(parse("\t- item|"), "check");
    expect(converted.doc).toBe("\t- [ ] item");
  });

  it("Notion importer converts nested HTML and Markdown lists to \\t indentation (leaving fenced code untouched)", async () => {
    const id = "abcdef1234567890abcdef1234567890";
    const zipBytes = zipSync({
      [`Notes ${id}.md`]: strToU8(
        [
          "# Notes",
          "",
          "- [ ] Parent",
          "  - [ ] Child",
          "    - [x] Grandchild",
          "",
          "```md",
          "- Code parent",
          "  - Keep spaces in fence",
          "```",
        ].join("\n"),
      ),
    });

    const fs = new MemoryFileSystem();
    await importNotionZip({ fs, zipBytes });
    const md = await fs.readText("Imported from Notion/Notes.md");
    expect(md).toContain("- [ ] Parent\n\t- [ ] Child\n\t\t- [x] Grandchild");
    expect(md).toContain("```md\n- Code parent\n  - Keep spaces in fence\n```");
  });
});

describe("Jump-free Option A web links & bare URLs", () => {
  it("always replaces [label](url), autolinks, and bare URLs even when the cursor is inside them", () => {
    const longUrl =
      "https://example.com/articles/2026/12/very-long-slug-that-exceeds-fifty-characters";
    const doc = `See [Google Docs](https://docs.google.com) and ${longUrl} and <https://example.org>`;

    // Place cursor right inside the markdown link
    const insideMdLink = doc.indexOf("Google") + 3;
    const stateInsideLink = EditorState.create({
      doc,
      selection: { anchor: insideMdLink },
      extensions: [markdownExtension()],
    });
    const specs1 = linkReplacementSpecs(stateInsideLink);
    expect(specs1).toHaveLength(3);
    expect(specs1[0]).toMatchObject({
      kind: "link",
      label: "Google Docs",
      title: "https://docs.google.com",
    });
    expect(specs1[1].kind).toBe("bare");
    expect(specs1[1].title).toBe(longUrl);
    expect(specs1[1].label.length).toBeLessThan(longUrl.length);
    expect(specs1[2]).toMatchObject({
      kind: "autolink",
      label: "https://example.org",
      title: "https://example.org",
    });

    // Place cursor right inside the long bare URL — still stays shortened, never expands
    const insideBareUrl = doc.indexOf("articles") + 2;
    const stateInsideBare = EditorState.create({
      doc,
      selection: { anchor: insideBareUrl },
      extensions: [markdownExtension()],
    });
    const specs2 = linkReplacementSpecs(stateInsideBare);
    expect(specs2).toEqual(specs1);
  });
});

describe("Jump-free Option A [[Page links]]", () => {
  const tree: TreeNode[] = [
    {
      name: "Work",
      path: "Work",
      hasFile: true,
      children: [
        { name: "Ideas", path: "Work/Ideas", hasFile: true, children: [] },
      ],
    },
  ];

  it("always replaces [[Page links]] even when the cursor is inside them", () => {
    const doc = "Open [[Work/Ideas|My Ideas]] and [[Missing Page]]";
    const insideFirst = doc.indexOf("My Ideas") + 2;
    const state = EditorState.create({
      doc,
      selection: { anchor: insideFirst },
      extensions: [pageLinksExtension(tree)],
    });

    const specs = pageLinkReplacementSpecs(state);
    expect(specs).toEqual([
      {
        from: 5,
        to: 28,
        label: "My Ideas",
        title: "Work/Ideas",
        missing: false,
      },
      {
        from: 33,
        to: 49,
        label: "Missing Page",
        title: "Missing Page",
        missing: true,
      },
    ]);
  });
});

describe("Jump-free live-preview images & cursor placement", () => {
  it("imageReplacementSpecs always replaces local images and skips external URLs", () => {
    const doc = [
      "Intro",
      "![Board](Week%202/.assets/board.png)",
      "![](https://example.com/remote.png)",
    ].join("\n");

    const specs = imageReplacementSpecs(doc, "Work/Week 2");
    expect(specs).toEqual([
      {
        from: 6,
        to: 42,
        repoPath: "Work/Week 2/.assets/board.png",
        alt: "Board",
      },
    ]);
  });

  it("insertImageBlock puts the cursor on a new line below the inserted image(s)", () => {
    const imgA = "![](Home/.assets/a.png)";
    const imgB = "![](Home/.assets/b.png)";

    // Empty doc -> image + newline, cursor on line below
    const empty = insertImageBlock({ doc: "", from: 0, to: 0 }, [imgA]);
    expect(empty).toEqual({
      doc: `${imgA}\n`,
      from: imgA.length + 1,
      to: imgA.length + 1,
    });

    // Mid-line -> leading newline + image + trailing newline, cursor at start of following text
    const mid = insertImageBlock({ doc: "Hello world", from: 5, to: 5 }, [imgA]);
    expect(mid.doc).toBe(`Hello\n${imgA}\n world`);
    expect(mid.from).toBe(`Hello\n${imgA}\n`.length);
    expect(mid.to).toBe(mid.from);

    // Already followed by newline -> does not double the newline, cursor lands on line below
    const beforeNl = insertImageBlock(
      { doc: "Top\n\nBottom", from: 4, to: 4 },
      [imgA],
    );
    expect(beforeNl.doc).toBe(`Top\n${imgA}\nBottom`);
    expect(beforeNl.from).toBe(`Top\n${imgA}\n`.length);

    // Multiple images -> cursor on new line below the last one
    const multi = insertImageBlock({ doc: "Line 1\n", from: 7, to: 7 }, [
      imgA,
      imgB,
    ]);
    expect(multi.doc).toBe(`Line 1\n${imgA}\n${imgB}\n`);
    expect(multi.from).toBe(multi.doc.length);

    // Empty embeds -> no-op
    const same = { doc: "Hi", from: 1, to: 1 };
    expect(insertImageBlock(same, [])).toEqual(same);
  });
});
