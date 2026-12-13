import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { importNotionZip } from "../src/core/notion-import";
import { checkboxWidgetRange } from "../src/editor/checkboxes";
import {
  applySlashCommand,
  currentBlockType,
  filterSlashCommands,
  setBlockType,
  SLASH_COMMANDS,
  slashMenuTrigger,
  toggleBlockquote,
  toggleInlineCode,
} from "../src/editor/text-menu";

describe("checkboxWidgetRange (clean checkbox display)", () => {
  it("covers the bullet marker and box for bullet checkboxes while keeping indent and boxFrom", () => {
    expect(checkboxWidgetRange(0, "- [ ] buy milk")).toEqual({
      from: 0,
      to: 5,
      boxFrom: 2,
      checked: false,
    });
    expect(checkboxWidgetRange(10, "  - [x] nested task")).toEqual({
      from: 12,
      to: 17,
      boxFrom: 14,
      checked: true,
    });
    expect(checkboxWidgetRange(0, "* [X] star task")).toEqual({
      from: 0,
      to: 5,
      boxFrom: 2,
      checked: true,
    });
    expect(checkboxWidgetRange(0, "+ [ ] plus task")).toEqual({
      from: 0,
      to: 5,
      boxFrom: 2,
      checked: false,
    });
  });

  it("keeps the number visible for numbered checkbox items", () => {
    expect(checkboxWidgetRange(0, "1. [ ] numbered task")).toEqual({
      from: 3,
      to: 6,
      boxFrom: 3,
      checked: false,
    });
    expect(checkboxWidgetRange(20, "  2) [x] indented numbered")).toEqual({
      from: 25,
      to: 28,
      boxFrom: 25,
      checked: true,
    });
  });

  it("returns null for non-checkbox lines", () => {
    expect(checkboxWidgetRange(0, "- plain bullet")).toBeNull();
    expect(checkboxWidgetRange(0, "[ ] not a list")).toBeNull();
    expect(checkboxWidgetRange(0, "plain text")).toBeNull();
  });
});

describe("slashMenuTrigger", () => {
  it("triggers at start of line, after indentation, or after whitespace", () => {
    expect(slashMenuTrigger("/", 1)).toEqual({ from: 0, to: 1, query: "" });
    expect(slashMenuTrigger("  /to", 5)).toEqual({
      from: 2,
      to: 5,
      query: "to",
    });
    expect(slashMenuTrigger("hello /h2", 9)).toEqual({
      from: 6,
      to: 9,
      query: "h2",
    });
    expect(slashMenuTrigger("first line\n/quote", 17)).toEqual({
      from: 11,
      to: 17,
      query: "quote",
    });
  });

  it("does not trigger mid-word, in URLs, after spaces, or inside code", () => {
    expect(slashMenuTrigger("and/or", 6)).toBeNull();
    expect(slashMenuTrigger("2026/12/13", 10)).toBeNull();
    expect(slashMenuTrigger("https://example.com/a", 21)).toBeNull();
    expect(slashMenuTrigger("/hello world", 12)).toBeNull();
    expect(slashMenuTrigger("`/todo`", 6)).toBeNull();
    expect(slashMenuTrigger("```\n/todo\n```", 9)).toBeNull();
  });
});

describe("filterSlashCommands", () => {
  it("returns all commands for empty query and filters by label, id, and keywords", () => {
    expect(filterSlashCommands("")).toHaveLength(SLASH_COMMANDS.length);
    const todoMatches = filterSlashCommands("to").map((c) => c.id);
    expect(todoMatches).toContain("todo");
    expect(todoMatches).toContain("toggle");

    const checkMatches = filterSlashCommands("checkbox").map((c) => c.id);
    expect(checkMatches[0]).toBe("todo");

    expect(filterSlashCommands("h2")[0]?.id).toBe("h2");
    expect(filterSlashCommands("zzzz-nothing")).toEqual([]);
  });
});

describe("applySlashCommand", () => {
  it("strips the /query and applies block and insert commands cleanly", () => {
    const h2 = applySlashCommand(
      { doc: "/h2", from: 3, to: 3 },
      { from: 0, to: 3, query: "h2" },
      "h2",
    );
    expect(h2).toEqual({ doc: "## ", from: 3, to: 3 });

    const todo = applySlashCommand(
      { doc: "  /todo", from: 7, to: 7 },
      { from: 2, to: 7, query: "todo" },
      "todo",
    );
    expect(todo).toEqual({ doc: "  - [ ] ", from: 8, to: 8 });

    const quote = applySlashCommand(
      { doc: "/q", from: 2, to: 2 },
      { from: 0, to: 2, query: "q" },
      "quote",
    );
    expect(quote).toEqual({ doc: "> ", from: 2, to: 2 });

    const toggle = applySlashCommand(
      { doc: "/toggle", from: 7, to: 7 },
      { from: 0, to: 7, query: "toggle" },
      "toggle",
    );
    expect(toggle.doc).toBe("<details>\n<summary></summary>\n\n\n</details>");
    expect(toggle.from).toBe("<details>\n<summary>".length);
    expect(toggle.to).toBe(toggle.from);

    const code = applySlashCommand(
      { doc: "/code", from: 5, to: 5 },
      { from: 0, to: 5, query: "code" },
      "code",
    );
    expect(code.doc).toBe("```\n\n```");
    expect(code.from).toBe(4);
    expect(code.to).toBe(4);

    const divider = applySlashCommand(
      { doc: "/div", from: 4, to: 4 },
      { from: 0, to: 4, query: "div" },
      "divider",
    );
    expect(divider).toEqual({ doc: "---\n", from: 4, to: 4 });

    const pageLink = applySlashCommand(
      { doc: "See /page", from: 9, to: 9 },
      { from: 4, to: 9, query: "page" },
      "page-link",
    );
    expect(pageLink).toEqual({ doc: "See [[", from: 6, to: 6 });

    const date = applySlashCommand(
      { doc: "Date: /date", from: 11, to: 11 },
      { from: 6, to: 11, query: "date" },
      "date",
      new Date(2026, 11, 13),
    );
    expect(date).toEqual({ doc: "Date: 2026-12-13", from: 16, to: 16 });

    const image = applySlashCommand(
      { doc: "Here /img", from: 9, to: 9 },
      { from: 5, to: 9, query: "img" },
      "image",
    );
    expect(image).toEqual({ doc: "Here ", from: 5, to: 5 });
  });
});

describe("inline code, blockquote, and block type conversion", () => {
  it("toggles inline code on single-line selections and returns null for multi-line", () => {
    expect(toggleInlineCode({ doc: "hello world", from: 6, to: 11 })).toEqual({
      doc: "hello `world`",
      from: 7,
      to: 12,
    });
    expect(toggleInlineCode({ doc: "hello `world`", from: 7, to: 12 })).toEqual({
      doc: "hello world",
      from: 6,
      to: 11,
    });
    expect(toggleInlineCode({ doc: "hello `world`", from: 6, to: 13 })).toEqual({
      doc: "hello world",
      from: 6,
      to: 11,
    });
    expect(toggleInlineCode({ doc: "a\nb", from: 0, to: 3 })).toBeNull();
  });

  it("toggles blockquote on and off cleanly", () => {
    const on = toggleBlockquote({ doc: "alpha\nbeta", from: 0, to: 10 });
    expect(on.doc).toBe("> alpha\n> beta");
    const off = toggleBlockquote(on);
    expect(off.doc).toBe("alpha\nbeta");
  });

  it("detects currentBlockType and converts seamlessly between any block types", () => {
    expect(currentBlockType({ doc: "plain", from: 2, to: 2 })).toBe("text");
    expect(currentBlockType({ doc: "## Heading", from: 4, to: 4 })).toBe("h2");
    expect(currentBlockType({ doc: "- bullet", from: 3, to: 3 })).toBe("bullet");
    expect(currentBlockType({ doc: "1. num", from: 3, to: 3 })).toBe("number");
    expect(currentBlockType({ doc: "- [ ] todo", from: 6, to: 6 })).toBe("check");
    expect(currentBlockType({ doc: "> quote", from: 3, to: 3 })).toBe("quote");

    // Bullet -> Heading 2 (replaces bullet marker cleanly)
    expect(setBlockType({ doc: "- bullet item", from: 2, to: 13 }, "h2").doc).toBe(
      "## bullet item",
    );
    // Heading 1 -> To-do
    expect(setBlockType({ doc: "# Title", from: 2, to: 7 }, "check").doc).toBe(
      "- [ ] Title",
    );
    // Quote -> Plain text
    expect(setBlockType({ doc: "> quoted line", from: 2, to: 8 }, "text").doc).toBe(
      "quoted line",
    );
    // Multi-line -> Numbered list
    expect(setBlockType({ doc: "- first\n- second", from: 0, to: 16 }, "number").doc).toBe(
      "1. first\n2. second",
    );
  });
});

describe("Notion importer polish (aside callouts & attached .zip files)", () => {
  const enc = new TextEncoder();

  it("converts Notion Markdown <aside> callout blocks into > blockquotes (outside code fences)", async () => {
    const id = "11111111111111111111111111111111";
    const otherId = "22222222222222222222222222222222";
    const md = [
      "# Guide",
      "",
      "<aside>",
      `💡 Important note linking to [Ref](Ref%20${otherId}.md).`,
      "Second line of callout.",
      "</aside>",
      "",
      "```html",
      "<aside>keep literal inside code fence</aside>",
      "```",
    ].join("\n");

    const zip = zipSync({
      [`Guide ${id}.md`]: enc.encode(md),
      [`Ref ${otherId}.md`]: enc.encode("# Ref\n"),
    });

    const fs = new MemoryFileSystem();
    const res = await importNotionZip({ fs, zipBytes: zip });
    expect(res.pagesImported).toBe(2);

    const out = await fs.readText("Imported from Notion/Guide.md");
    expect(out).not.toContain("<aside>\n💡");
    expect(out).toContain(
      "> 💡 Important note linking to [[Imported from Notion/Ref]].",
    );
    expect(out).toContain("> Second line of callout.");
    expect(out).toContain("<aside>keep literal inside code fence</aside>");
  });

  it("keeps .zip files attached inside page subfolders as attachments instead of unpacking or failing", async () => {
    const id = "33333333333333333333333333333333";
    const attachedZip = zipSync({ "readme.txt": enc.encode("inside archive") });
    const corruptAttachedZip = enc.encode("not-a-valid-zip-or-encrypted");

    const exportZip = zipSync({
      [`Project ${id}.md`]: enc.encode(
        "# Project\n\nDownload [bundle.zip](Project/bundle.zip) and [locked.zip](Project/locked.zip).\n",
      ),
      "Project/bundle.zip": attachedZip,
      "Project/locked.zip": corruptAttachedZip,
    });

    const fs = new MemoryFileSystem();
    const res = await importNotionZip({ fs, zipBytes: exportZip });

    expect(res.pagesImported).toBe(1);
    expect(res.attachmentsImported).toBe(2);
    expect(res.warnings).toEqual([]);

    const out = await fs.readText("Imported from Notion/Project.md");
    expect(out).toContain("[bundle.zip](Project/.assets/bundle.zip)");
    expect(out).toContain("[locked.zip](Project/.assets/locked.zip)");
    expect(
      await fs.readBytes("Imported from Notion/Project/.assets/bundle.zip"),
    ).toEqual(attachedZip);
    expect(
      await fs.readBytes("Imported from Notion/Project/.assets/locked.zip"),
    ).toEqual(corruptAttachedZip);
  });
});
