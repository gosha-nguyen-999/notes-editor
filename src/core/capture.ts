const LIST_MARKER_RE = /^(?:[-*+]|\d+\.)\s+/;
const LINE_LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)\s+/;

/** "" → "Inbox.md"; "Work" → "Work/Inbox.md". */
export function inboxPath(captureFolder: string): string {
  const clean = captureFolder
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return clean === "" ? "Inbox.md" : `${clean}/Inbox.md`;
}

/**
 * The capture as list lines: "- text" (a marker the user typed is kept),
 * later lines indented 2 spaces, blank edge lines dropped; null when there's nothing.
 */
export function captureLines(text: string): string[] | null {
  const rawLines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""));

  let start = 0;
  while (start < rawLines.length && rawLines[start].trim() === "") {
    start++;
  }
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end].trim() === "") {
    end--;
  }
  if (start > end) {
    return null;
  }

  const trimmed = rawLines.slice(start, end + 1);
  const firstClean = trimmed[0].replace(/^[ \t]+/, "");
  const firstLine = LIST_MARKER_RE.test(firstClean)
    ? firstClean
    : `- ${firstClean}`;

  const result: string[] = [firstLine];
  for (let i = 1; i < trimmed.length; i++) {
    const line = trimmed[i];
    result.push(line.trim() === "" ? "" : `  ${line}`);
  }
  return result;
}

function endsWithList(lines: readonly string[]): boolean {
  let i = lines.length - 1;
  while (i >= 0) {
    const line = lines[i];
    if (LINE_LIST_ITEM_RE.test(line)) {
      return true;
    }
    if (/^[ \t]+\S/.test(line)) {
      i--;
      continue;
    }
    return false;
  }
  return false;
}

/**
 * New file text, or null for an empty capture. A new or empty file starts with "# Inbox".
 * Appends directly after a list (or its indented lines); otherwise after one blank line.
 * Always ends with one "\n".
 */
export function appendCapture(
  existing: string | null,
  text: string,
): string | null {
  const lines = captureLines(text);
  if (!lines) {
    return null;
  }
  const block = lines.join("\n");

  if (existing === null || existing.trim().length === 0) {
    return `# Inbox\n\n${block}\n`;
  }

  const existingLines = existing
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");
  while (
    existingLines.length > 0 &&
    existingLines[existingLines.length - 1].trim() === ""
  ) {
    existingLines.pop();
  }

  const sep = endsWithList(existingLines) ? "\n" : "\n\n";
  return `${existingLines.join("\n")}${sep}${block}\n`;
}
