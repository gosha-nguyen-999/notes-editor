import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { zipSync, strToU8 } from "fflate";
import {
  hiddenMarkerRanges,
  markdownExtension,
  markdownStyles,
} from "../src/editor/md-style";
import { findPageLinks } from "../src/core/page-links";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { importNotionZip } from "../src/core/notion-import";

const createState = (doc: string, cursor = 0) =>
  EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: [markdownExtension()],
  });

const stripHidden = (doc: string, cursor = 0): string => {
  const state = createState(doc, cursor);
  const ranges = hiddenMarkerRanges(state);
  let out = "";
  let pos = 0;
  for (const r of ranges) {
    out += doc.slice(pos, r.from);
    pos = r.to;
  }
  out += doc.slice(pos);
  return out;
};

describe("Jump-free hidden Markdown markers", () => {
  it("hides bold, italic, strikethrough, inline code, and ATX heading markers (with space) even when cursor is inside", () => {
    const doc = [
      "# Main Title",
      "## Sub Heading",
      "Some **bold**, *italic*, ~~strike~~, and `code`.",
    ].join("\n");

    // Place cursor right inside **bold**
    const insideBold = doc.indexOf("bold") + 2;
    expect(stripHidden(doc, insideBold)).toBe(
      [
        "Main Title",
        "Sub Heading",
        "Some bold, italic, strike, and code.",
      ].join("\n"),
    );

    // Place cursor inside # Main Title — still stays hidden
    expect(stripHidden(doc, 4)).toBe(stripHidden(doc, insideBold));
  });

  it("does NOT hide fenced code block markers", () => {
    const doc = "```ts\nconst **x** = 1;\n```";
    expect(hiddenMarkerRanges(createState(doc))).toEqual([]);
    expect(markdownStyles(createState(doc)).lines).toEqual([
      { line: 1, cls: "md-codeblock" },
      { line: 2, cls: "md-codeblock" },
      { line: 3, cls: "md-codeblock" },
    ]);
  });

  it("formats bold inside tab-indented lists even after a non-list line (IndentedCode disabled)", () => {
    const doc = [
      "Intro paragraph.",
      "",
      "\t- **Problem**",
      "\t\t- IDF + stemming limitations",
      "\t- **Options explored**",
    ].join("\n");

    const state = createState(doc);
    const styles = markdownStyles(state);
    // Must NOT be treated as md-codeblock
    expect(styles.lines.some((l) => l.cls === "md-codeblock")).toBe(false);
    // Both **Problem** and **Options explored** get md-strong
    const strongTexts = styles.marks
      .filter((m) => m.cls === "md-strong")
      .map((m) => doc.slice(m.from, m.to));
    expect(strongTexts).toEqual(["**Problem**", "**Options explored**"]);

    // And their ** markers are hidden cleanly
    expect(stripHidden(doc)).toBe(
      [
        "Intro paragraph.",
        "",
        "\t- Problem",
        "\t\t- IDF + stemming limitations",
        "\t- Options explored",
      ].join("\n"),
    );
  });
});

describe("Notion importer strips icon images from [[Page links]]", () => {
  it("strips ![](https://app.notion.com/icons/...) from Markdown page-link labels", async () => {
    const hubId = "aaaa1111bbbb2222cccc3333dddd4444";
    const targetId = "eeee5555ffff66660000111122223333";

    const zipBytes = zipSync({
      [`Hub ${hubId}.md`]: strToU8(
        [
          "# Hub",
          "",
          `[![](https://app.notion.com/icons/activity_lightgray.svg)Product Sense](Product%20Sense%20${targetId}.md)`,
          `[![](https://app.notion.com/icons/book_gray.svg)Custom Label](Product%20Sense%20${targetId}.md)`,
        ].join("\n"),
      ),
      [`Product Sense ${targetId}.md`]: strToU8("# Product Sense\n"),
    });

    const fs = new MemoryFileSystem();
    await importNotionZip({ fs, zipBytes });
    const md = await fs.readText("Imported from Notion/Hub.md");

    expect(md).not.toContain("app.notion.com/icons");
    expect(md).toContain("[[Imported from Notion/Product Sense]]");
    expect(md).toContain("[[Imported from Notion/Product Sense|Custom Label]]");

    // Both links parse cleanly as valid [[Page links]]
    const parsed = findPageLinks(md);
    expect(parsed.map((l) => l.displayText)).toEqual([
      "Product Sense",
      "Custom Label",
    ]);
  });

  it("strips decorative icon <img> inside <a> links in HTML Notion exports", async () => {
    const hubId = "12345678123456781234567812345678";
    const targetId = "87654321876543218765432187654321";

    const html = [
      "<html><body><article><header><h1 class=\"page-title\">Hub</h1></header><div class=\"page-body\">",
      `<p><a href="Product%20Sense%20${targetId}.html"><img class="icon" src="https://app.notion.com/icons/activity_lightgray.svg">Product Sense</a></p>`,
      "</div></article></body></html>",
    ].join("");

    const zipBytes = zipSync({
      [`Hub ${hubId}.html`]: strToU8(html),
      [`Product Sense ${targetId}.html`]: strToU8(
        "<html><body><article><header><h1 class=\"page-title\">Product Sense</h1></header><div class=\"page-body\"></div></article></body></html>",
      ),
    });

    const fs = new MemoryFileSystem();
    await importNotionZip({ fs, zipBytes });
    const md = await fs.readText("Imported from Notion/Hub.md");

    expect(md).not.toContain("app.notion.com/icons");
    expect(md).toContain("[[Imported from Notion/Product Sense]]");
    expect(findPageLinks(md).map((l) => l.displayText)).toEqual([
      "Product Sense",
    ]);
  });
});
