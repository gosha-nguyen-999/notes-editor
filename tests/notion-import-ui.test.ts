import { describe, expect, it } from "vitest";
import type {
  NotionImportResult,
  NotionImportWarning,
} from "../src/core/notion-import";
import {
  firstImportedPagePath,
  formatImportError,
  formatImportProgress,
  formatImportSummary,
  groupImportWarnings,
} from "../src/core/notion-import-ui";
import type { TreeNode } from "../src/core/pages";

describe("formatImportProgress", () => {
  it("formats extracting phase", () => {
    expect(
      formatImportProgress({ phase: "extracting", done: 0, total: 1 }),
    ).toBe("Unpacking zip…");
  });

  it("formats importing phase with 1-based current page count", () => {
    expect(
      formatImportProgress({
        phase: "importing",
        done: 0,
        total: 12,
        currentPage: "Imported from Notion/Work",
      }),
    ).toBe("Importing page 1 of 12…");
    expect(
      formatImportProgress({
        phase: "importing",
        done: 4,
        total: 12,
        currentPage: "Imported from Notion/Work/Week 2",
      }),
    ).toBe("Importing page 5 of 12…");
  });

  it("formats finishing state and zero-page fallback", () => {
    expect(
      formatImportProgress({ phase: "importing", done: 1, total: 1 }),
    ).toBe("Finishing import (1 page)…");
    expect(
      formatImportProgress({ phase: "importing", done: 5, total: 5 }),
    ).toBe("Finishing import (5 pages)…");
    expect(
      formatImportProgress({ phase: "importing", done: 0, total: 0 }),
    ).toBe("Importing…");
  });
});

describe("formatImportSummary", () => {
  it("explains clearly when no Notion pages were found", () => {
    const empty: NotionImportResult = {
      rootPath: "Imported from Notion",
      pagesImported: 0,
      imagesImported: 0,
      attachmentsImported: 0,
      warnings: [],
    };
    expect(formatImportSummary(empty)).toEqual({
      headline: "No Notion pages found in this zip.",
      details: "Make sure you exported from Notion as HTML or Markdown & CSV.",
      hasWarnings: false,
    });
  });

  it("uses singular and plural counts and omits zero image/attachment counts", () => {
    const singlePage: NotionImportResult = {
      rootPath: "Imported from Notion",
      pagesImported: 1,
      imagesImported: 0,
      attachmentsImported: 0,
      warnings: [],
    };
    expect(formatImportSummary(singlePage)).toEqual({
      headline: 'Imported into "Imported from Notion"',
      details: "1 page",
      hasWarnings: false,
    });

    const mixed: NotionImportResult = {
      rootPath: "Imported from Notion (2)",
      pagesImported: 12,
      imagesImported: 1,
      attachmentsImported: 3,
      warnings: [
        {
          sourcePath: "big.bin",
          reason: "too-large",
          message: "Skipped oversized asset (> 10 MB): big.bin",
        },
      ],
    };
    expect(formatImportSummary(mixed)).toEqual({
      headline: 'Imported into "Imported from Notion (2)"',
      details: "12 pages, 1 image, 3 attachments",
      hasWarnings: true,
    });

    const oneOfEach: NotionImportResult = {
      rootPath: "Imported from Notion",
      pagesImported: 2,
      imagesImported: 4,
      attachmentsImported: 1,
      warnings: [],
    };
    expect(formatImportSummary(oneOfEach).details).toBe(
      "2 pages, 4 images, 1 attachment",
    );
  });
});

describe("groupImportWarnings", () => {
  it("returns an empty array when there are no warnings", () => {
    expect(groupImportWarnings([])).toEqual([]);
  });

  it("groups warnings in canonical order with clear labels and omits empty groups", () => {
    const warnings: NotionImportWarning[] = [
      {
        sourcePath: "missing.png",
        reason: "missing-asset",
        message: "Asset not found: missing.png",
      },
      {
        sourcePath: "../escape.md",
        reason: "invalid-zip-entry",
        message: "Skipped unsafe zip entry: ../escape.md",
      },
      {
        sourcePath: "video.mp4",
        reason: "too-large",
        message: "Skipped oversized asset (> 10 MB): video.mp4",
      },
      {
        sourcePath: "photo.png",
        reason: "missing-asset",
        message: "Asset not found: photo.png",
      },
    ];

    const groups = groupImportWarnings(warnings);
    expect(groups.map((g) => [g.reason, g.label, g.items.length])).toEqual([
      ["too-large", "Files over 10 MB (skipped)", 1],
      ["missing-asset", "Missing images or files", 2],
      ["invalid-zip-entry", "Skipped unsafe zip entries", 1],
    ]);
    expect(groups[1].items.map((w) => w.sourcePath)).toEqual([
      "missing.png",
      "photo.png",
    ]);
  });

  it("includes unsupported-file group when present", () => {
    const groups = groupImportWarnings([
      {
        sourcePath: "table.csv",
        reason: "unsupported-file",
        message: "Skipped CSV database: table.csv",
      },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe("unsupported-file");
    expect(groups[0].label).toBe("Unsupported files");
  });
});

describe("formatImportError", () => {
  it("uses non-empty Error messages and falls back cleanly otherwise", () => {
    expect(
      formatImportError(new Error("  Couldn't read the Notion export zip file.  ")),
    ).toBe("Couldn't read the Notion export zip file.");
    expect(formatImportError(new Error("   "))).toBe(
      "Couldn't import the Notion zip file.",
    );
    expect(formatImportError("something failed")).toBe(
      "Couldn't import the Notion zip file.",
    );
    expect(formatImportError(null)).toBe("Couldn't import the Notion zip file.");
  });
});

describe("firstImportedPagePath", () => {
  const baseResult: NotionImportResult = {
    rootPath: "Imported from Notion",
    pagesImported: 2,
    imagesImported: 0,
    attachmentsImported: 0,
    warnings: [],
  };

  it("returns the first child page under rootPath when children exist", () => {
    const tree: TreeNode[] = [
      { name: "Inbox", path: "Inbox", hasFile: true, children: [] },
      {
        name: "Imported from Notion",
        path: "Imported from Notion",
        hasFile: true,
        children: [
          {
            name: "Personal",
            path: "Imported from Notion/Personal",
            hasFile: true,
            children: [],
          },
          {
            name: "Work",
            path: "Imported from Notion/Work",
            hasFile: true,
            children: [],
          },
        ],
      },
    ];
    expect(firstImportedPagePath(baseResult, tree)).toBe(
      "Imported from Notion/Personal",
    );
  });

  it("falls back to rootPath when the root has no children, or null if absent", () => {
    const treeNoChildren: TreeNode[] = [
      {
        name: "Imported from Notion",
        path: "Imported from Notion",
        hasFile: true,
        children: [],
      },
    ];
    expect(firstImportedPagePath(baseResult, treeNoChildren)).toBe(
      "Imported from Notion",
    );
    expect(firstImportedPagePath(baseResult, [])).toBeNull();
  });
});
