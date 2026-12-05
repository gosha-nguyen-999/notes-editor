import type { TextState } from "./lists";
import { findToggles, type Toggle } from "./toggles";

interface LineCol {
  line: number;
  col: number;
}

function splitDoc(doc: string): { lines: string[]; starts: number[] } {
  const lines = doc.split("\n");
  const starts: number[] = new Array(lines.length);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    starts[i] = offset;
    offset += lines[i].length + 1;
  }
  return { lines, starts };
}

function offsetToLineCol(starts: number[], pos: number): LineCol {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo, col: pos - starts[lo] };
}

function lineColToOffset(lines: string[], lc: LineCol): number {
  let offset = 0;
  for (let i = 0; i < lc.line; i++) {
    offset += lines[i].length + 1;
  }
  return offset + Math.max(0, Math.min(lc.col, lines[lc.line].length));
}

export function encodeTitle(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Innermost toggle whose lines include `line` (1-based). */
export function toggleAt(doc: string, line: number): Toggle | null {
  const toggles = findToggles(doc);
  let found: Toggle | null = null;
  for (const t of toggles) {
    if (t.detailsLine <= line && line <= t.closeLine) {
      if (found === null || t.depth >= found.depth) {
        found = t;
      }
    }
  }
  return found;
}

/** The first line touched by the selection (trimmed, escaped) becomes the title; the other selected lines the content.
 *  Written as: <details> / <summary>Title</summary> / blank / content (or one empty line) / blank / </details>.
 *  No content: cursor on the empty content line. With content: the content is selected. */
export function wrapInToggle(s: TextState): TextState {
  const { lines, starts } = splitDoc(s.doc);
  const fromLC = offsetToLineCol(starts, s.from);
  const toLC = offsetToLineCol(starts, s.to);

  const firstLine = fromLC.line;
  let lastLine = toLC.line;
  if (s.to > s.from && toLC.col === 0 && lastLine > firstLine) {
    lastLine--;
  }

  const title = encodeTitle(lines[firstLine].trim());
  const contentLines = lines.slice(firstLine + 1, lastLine + 1);
  const hasContent = contentLines.length > 0;
  const bodyLines = hasContent ? contentLines : [""];

  const inserted = [
    "<details>",
    `<summary>${title}</summary>`,
    "",
    ...bodyLines,
    "",
    "</details>",
  ];

  lines.splice(firstLine, lastLine - firstLine + 1, ...inserted);

  const bodyStartLine = firstLine + 3;
  const bodyEndLine = bodyStartLine + bodyLines.length - 1;
  const from = lineColToOffset(lines, { line: bodyStartLine, col: 0 });
  const to = hasContent
    ? lineColToOffset(lines, {
        line: bodyEndLine,
        col: lines[bodyEndLine].length,
      })
    : from;

  return {
    doc: lines.join("\n"),
    from,
    to,
  };
}

/** Removes the innermost toggle around `line`: the title stays as a plain line (decoded), the content stays,
 *  the tag lines and the blank lines right after the summary and right before </details> go. null outside a toggle. */
export function removeToggle(s: TextState, line: number): TextState | null {
  const t = toggleAt(s.doc, line);
  if (!t) return null;

  const { lines, starts } = splitDoc(s.doc);
  const fromLC = offsetToLineCol(starts, s.from);
  const toLC = offsetToLineCol(starts, s.to);
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];

  const dIdx = t.detailsLine - 1;
  const sIdx = t.summaryLine - 1;
  const cIdx = t.closeLine - 1;

  let bodyStart = sIdx + 1;
  let bodyEnd = cIdx - 1;
  if (bodyStart <= bodyEnd && lines[bodyStart].trim() === "") {
    bodyStart++;
  }
  if (bodyStart <= bodyEnd && lines[bodyEnd].trim() === "") {
    bodyEnd--;
  }

  const summaryMatch = /^([ \t]*<summary>)/i.exec(lines[sIdx]);
  const openTagLen = summaryMatch ? summaryMatch[1].length : 0;

  const bodyLines =
    bodyStart <= bodyEnd ? lines.slice(bodyStart, bodyEnd + 1) : [];
  const replacement = [t.title, ...bodyLines];
  const oldBlockLen = cIdx - dIdx + 1;
  const newBlockLen = replacement.length;

  for (const lc of tracked) {
    if (lc.line < dIdx) continue;
    if (lc.line > cIdx) {
      lc.line += newBlockLen - oldBlockLen;
    } else if (lc.line === sIdx) {
      lc.line = dIdx;
      lc.col = Math.max(0, Math.min(lc.col - openTagLen, t.title.length));
    } else if (lc.line >= bodyStart && lc.line <= bodyEnd) {
      lc.line = dIdx + 1 + (lc.line - bodyStart);
    } else if (lc.line < bodyStart) {
      lc.line = dIdx;
      lc.col = 0;
    } else {
      lc.line = dIdx + newBlockLen - 1;
      lc.col = lines[bodyEnd]?.length ?? 0;
    }
  }

  lines.splice(dIdx, oldBlockLen, ...replacement);

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

/** Rewrites only the <details> line: "<details open>" or "<details>". null outside a toggle. */
export function setToggleDefault(
  s: TextState,
  line: number,
  open: boolean,
): TextState | null {
  const t = toggleAt(s.doc, line);
  if (!t) return null;

  const { lines, starts } = splitDoc(s.doc);
  const fromLC = offsetToLineCol(starts, s.from);
  const toLC = offsetToLineCol(starts, s.to);
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];

  const dIdx = t.detailsLine - 1;
  const lead = lines[dIdx].match(/^[ \t]*/)?.[0] ?? "";
  const nextLine = `${lead}${open ? "<details open>" : "<details>"}`;
  lines[dIdx] = nextLine;

  for (const lc of tracked) {
    if (lc.line === dIdx) {
      lc.col = Math.min(lc.col, nextLine.length);
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}
