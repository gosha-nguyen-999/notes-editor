import { describe, expect, it } from "vitest";
import { AttachmentError, MAX_ATTACHMENT_BYTES } from "../src/core/attachments";
import { markdownToFormatted } from "../src/editor/copy-formatted";
import {
  findMarkdownImages,
  formatAttachmentError,
  imageFormattedFallback,
  insertImageMarkdown,
} from "../src/editor/images-editor";

describe("findMarkdownImages", () => {
  it("finds local and external markdown images with offsets, 1-based line numbers, and resolved repoPath", () => {
    const doc = [
      "# Week 2",
      "Before ![Sprint board](Week%202/.assets/board%201.png) after",
      '![Caption](<Week 2/.assets/pic (2).jpg> "team photo")',
      "![](https://example.com/remote.png)",
    ].join("\n");

    const found = findMarkdownImages(doc, "Work/Week 2");
    expect(found).toHaveLength(3);

    expect(found[0]).toMatchObject({
      lineNumber: 2,
      alt: "Sprint board",
      rawTarget: "Week%202/.assets/board%201.png",
      repoPath: "Work/Week 2/.assets/board 1.png",
    });
    expect(doc.slice(found[0].from, found[0].to)).toBe(
      "![Sprint board](Week%202/.assets/board%201.png)",
    );

    expect(found[1]).toMatchObject({
      lineNumber: 3,
      alt: "Caption",
      rawTarget: "Week 2/.assets/pic (2).jpg",
      repoPath: "Work/Week 2/.assets/pic (2).jpg",
    });

    expect(found[2]).toMatchObject({
      lineNumber: 4,
      alt: "",
      rawTarget: "https://example.com/remote.png",
      repoPath: null,
    });
  });

  it("skips fenced code blocks, inline code spans, backslash escapes, and ![[wiki embeds]]", () => {
    const doc = [
      "Escaped \\![skip](Week%202/.assets/a.png) and `![code](Week%202/.assets/b.png)`",
      "Wiki embed ![[Week 2/.assets/c.png]]",
      "```md",
      "![fenced](Week%202/.assets/d.png)",
      "```",
      "Real ![ok](Week%202/.assets/real.webp)",
    ].join("\n");

    const found = findMarkdownImages(doc, "Work/Week 2");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      lineNumber: 6,
      alt: "ok",
      repoPath: "Work/Week 2/.assets/real.webp",
    });
  });
});

describe("insertImageMarkdown", () => {
  it("keeps embeds cleanly on their own lines and places cursor after the last embed", () => {
    const embedA = "![a](Home/.assets/a.png)";
    const embedB = "![b](Home/.assets/b.png)";

    // Empty doc
    expect(insertImageMarkdown({ doc: "", from: 0, to: 0 }, [embedA])).toEqual({
      doc: embedA,
      from: embedA.length,
      to: embedA.length,
    });

    // Mid-line cursor adds newlines on both sides
    const mid = insertImageMarkdown({ doc: "Hello world", from: 5, to: 5 }, [embedA]);
    expect(mid.doc).toBe(`Hello\n${embedA}\n world`);
    expect(mid.from).toBe(5 + 1 + embedA.length);
    expect(mid.to).toBe(mid.from);

    // Start of blank line at end of doc adds no extra blank lines
    const endBlank = insertImageMarkdown({ doc: "Line 1\n", from: 7, to: 7 }, [embedA, embedB]);
    expect(endBlank.doc).toBe(`Line 1\n${embedA}\n${embedB}`);
    expect(endBlank.from).toBe(endBlank.doc.length);

    // Empty embeds array is a no-op
    const unchanged = { doc: "Hi", from: 1, to: 1 };
    expect(insertImageMarkdown(unchanged, [])).toEqual(unchanged);
  });
});

describe("formatAttachmentError", () => {
  it("maps AttachmentError codes to clear user messages", () => {
    expect(
      formatAttachmentError(new AttachmentError("too-large", "too big", MAX_ATTACHMENT_BYTES)),
    ).toBe("Image is too large (max 10 MB).");
    expect(formatAttachmentError(new AttachmentError("empty", "empty"))).toBe(
      "Image file is empty.",
    );
    expect(
      formatAttachmentError(new AttachmentError("unsupported-type", "nope")),
    ).toBe("Unsupported image format.");
    expect(formatAttachmentError(new Error("boom"))).toBe("Couldn't add image.");
  });
});

describe("imageFormattedFallback & markdownToFormatted", () => {
  it("formats image fallbacks cleanly and escapes HTML in Copy as formatted text", () => {
    expect(imageFormattedFallback("Architecture <v1>", "Week%202/.assets/a.png")).toBe(
      "[Image: Architecture <v1>]",
    );
    expect(imageFormattedFallback("  ", "Week%202/.assets/my%20shot.png")).toBe(
      "[Image: my shot.png]",
    );
    expect(imageFormattedFallback("", "")).toBe("[Image]");

    const formatted = markdownToFormatted(
      "See ![Board <1>](Week%202/.assets/board.png) and ![](Week%202/.assets/my%20shot.png).",
    );
    expect(formatted.text).toBe("See [Image: Board <1>] and [Image: my shot.png].");
    expect(formatted.html).toContain("[Image: Board &lt;1&gt;]");
    expect(formatted.html).toContain("[Image: my shot.png]");
    expect(formatted.html).not.toContain("<img");
  });
});
