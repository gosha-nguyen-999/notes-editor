import { describe, expect, it } from "vitest";
import { AttachmentError, MAX_ATTACHMENT_BYTES } from "../src/core/attachments";
import {
  BLOCKED_ATTACHMENT_EXTENSIONS,
  findMarkdownAttachments,
  formatAssetEmbed,
  formatAttachmentMarkdown,
  formatFileAttachmentError,
  insertAttachmentMarkdown,
  isBlockedAttachmentFile,
} from "../src/editor/attachments-editor";
import { markdownToFormatted } from "../src/editor/copy-formatted";

describe("attachment formatting & safety", () => {
  it("blocks executable/script extensions and allows safe documents and images", () => {
    for (const ext of [".exe", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".msi", ".apk", ".sh", ".lnk"]) {
      expect(BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)).toBe(true);
    }
    for (const bad of ["setup.EXE", "run.bat", "script.Ps1", "app.apk", "Work/.assets/hack.vbs"]) {
      expect(isBlockedAttachmentFile(bad)).toBe(true);
    }
    for (const ok of ["spec.pdf", "archive.zip", "notes.txt", "data.csv", "deck.pptx", "photo.png", "README"]) {
      expect(isBlockedAttachmentFile(ok)).toBe(false);
    }
  });

  it("formats attachment markdown links and routes images vs other files in formatAssetEmbed", () => {
    expect(formatAttachmentMarkdown("Work/Week 2", "sprint spec (1).pdf")).toBe(
      "[sprint spec (1).pdf](Week%202/.assets/sprint%20spec%20%281%29.pdf)",
    );
    expect(formatAttachmentMarkdown("Work/Week 2", "spec.pdf", "Q4 [Final]\nSpec")).toBe(
      "[Q4 Final Spec](Week%202/.assets/spec.pdf)",
    );
    expect(formatAttachmentMarkdown("Work/Week 2", "spec.pdf", "   ")).toBe(
      "[spec.pdf](Week%202/.assets/spec.pdf)",
    );

    expect(formatAssetEmbed("Work/Week 2", "board.png")).toBe(
      "![](Week%202/.assets/board.png)",
    );
    expect(formatAssetEmbed("Work/Week 2", "spec.pdf")).toBe(
      "[spec.pdf](Week%202/.assets/spec.pdf)",
    );
    // SVG is treated as a non-image attachment (never inlined as <img>)
    expect(formatAssetEmbed("Work/Week 2", "icon.svg")).toBe(
      "[icon.svg](Week%202/.assets/icon.svg)",
    );
  });

  it("maps AttachmentError codes to general file attachment messages", () => {
    expect(
      formatFileAttachmentError(new AttachmentError("too-large", "big", MAX_ATTACHMENT_BYTES)),
    ).toBe("File is too large (max 10 MB).");
    expect(formatFileAttachmentError(new AttachmentError("empty", "empty"))).toBe(
      "File is empty.",
    );
    expect(formatFileAttachmentError(new Error("boom"))).toBe("Couldn't attach file.");
  });
});

describe("findMarkdownAttachments", () => {
  it("finds local .assets links and skips images, external links, page links, escapes, and code", () => {
    const doc = [
      "# Week 2",
      "Read [Sprint Spec](Week%202/.assets/sprint%20spec.pdf) and [Archive](<Week 2/.assets/data (1).zip> \"v1\")",
      "Image ![shot](Week%202/.assets/shot.png) is excluded.",
      "Web [docs](https://example.com/Week%202/.assets/a.pdf) and [[Work/Week 1]] are excluded.",
      "Escaped \\[skip](Week%202/.assets/a.pdf) and `[code](Week%202/.assets/b.pdf)` are excluded.",
      "```md",
      "[fenced](Week%202/.assets/c.pdf)",
      "```",
    ].join("\n");

    const found = findMarkdownAttachments(doc, "Work/Week 2");
    expect(found).toHaveLength(2);

    expect(found[0]).toMatchObject({
      lineNumber: 2,
      label: "Sprint Spec",
      rawTarget: "Week%202/.assets/sprint%20spec.pdf",
      repoPath: "Work/Week 2/.assets/sprint spec.pdf",
      fileName: "sprint spec.pdf",
    });
    expect(doc.slice(found[0].from, found[0].to)).toBe(
      "[Sprint Spec](Week%202/.assets/sprint%20spec.pdf)",
    );

    expect(found[1]).toMatchObject({
      lineNumber: 2,
      label: "Archive",
      rawTarget: "Week 2/.assets/data (1).zip",
      repoPath: "Work/Week 2/.assets/data (1).zip",
      fileName: "data (1).zip",
    });
  });
});

describe("insertAttachmentMarkdown & Copy as formatted text", () => {
  it("places inserted attachment links cleanly on their own lines and formats cleanly on copy", () => {
    const link = "[spec.pdf](Work/.assets/spec.pdf)";
    const next = insertAttachmentMarkdown({ doc: "See below:", from: 10, to: 10 }, [link]);
    expect(next.doc).toBe(`See below:\n${link}`);
    expect(next.from).toBe(next.doc.length);

    const formatted = markdownToFormatted(`Read ${link}.`);
    expect(formatted.text).toBe("Read spec.pdf.");
    expect(formatted.html).toContain("Read spec.pdf.");
    expect(formatted.html).not.toContain("<a ");
  });
});
