import type {
  NotionImportProgress,
  NotionImportResult,
  NotionImportWarning,
} from "./notion-import";
import type { TreeNode } from "./pages";

export interface ImportSummaryDisplay {
  headline: string;
  details: string;
  hasWarnings: boolean;
}

export interface WarningGroup {
  reason: NotionImportWarning["reason"];
  label: string;
  items: NotionImportWarning[];
}

const WARNING_ORDER: ReadonlyArray<{
  reason: NotionImportWarning["reason"];
  label: string;
}> = [
  { reason: "too-large", label: "Files over 10 MB (skipped)" },
  { reason: "missing-asset", label: "Missing images or files" },
  { reason: "invalid-zip-entry", label: "Skipped unsafe zip entries" },
  { reason: "unsupported-file", label: "Unsupported files" },
];

export function formatImportProgress(progress: NotionImportProgress): string {
  if (progress.phase === "extracting") {
    return "Unpacking zip…";
  }
  if (progress.total <= 0) {
    return "Importing…";
  }
  const done = Math.max(0, Math.floor(progress.done));
  if (done < progress.total) {
    return `Importing page ${done + 1} of ${progress.total}…`;
  }
  return `Finishing import (${progress.total} ${progress.total === 1 ? "page" : "pages"})…`;
}

export function formatImportSummary(
  result: NotionImportResult,
): ImportSummaryDisplay {
  const hasWarnings = result.warnings.length > 0;
  if (result.pagesImported === 0) {
    return {
      headline: "No Notion pages found in this zip.",
      details: "Make sure you exported from Notion as HTML or Markdown & CSV.",
      hasWarnings,
    };
  }

  const parts: string[] = [
    `${result.pagesImported} ${result.pagesImported === 1 ? "page" : "pages"}`,
  ];
  if (result.imagesImported > 0) {
    parts.push(
      `${result.imagesImported} ${result.imagesImported === 1 ? "image" : "images"}`,
    );
  }
  if (result.attachmentsImported > 0) {
    parts.push(
      `${result.attachmentsImported} ${result.attachmentsImported === 1 ? "attachment" : "attachments"}`,
    );
  }

  return {
    headline: `Imported into "${result.rootPath}"`,
    details: parts.join(", "),
    hasWarnings,
  };
}

export function groupImportWarnings(
  warnings: NotionImportWarning[],
): WarningGroup[] {
  if (warnings.length === 0) return [];
  const buckets = new Map<NotionImportWarning["reason"], NotionImportWarning[]>();
  for (const warning of warnings) {
    const list = buckets.get(warning.reason);
    if (list) list.push(warning);
    else buckets.set(warning.reason, [warning]);
  }

  const groups: WarningGroup[] = [];
  for (const { reason, label } of WARNING_ORDER) {
    const items = buckets.get(reason);
    if (items && items.length > 0) {
      groups.push({ reason, label, items });
    }
  }
  return groups;
}

export function formatImportError(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return "Couldn't import the Notion zip file.";
}

export function firstImportedPagePath(
  result: NotionImportResult,
  tree: TreeNode[],
): string | null {
  const root = tree.find((node) => node.path === result.rootPath);
  if (!root) return null;
  if (root.children.length > 0) {
    return root.children[0].path;
  }
  return root.path;
}
