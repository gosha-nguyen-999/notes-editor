import { findPageLinks, type PageLink } from "../core/page-links";
import { hrefOf, isBlockedLink } from "./links";

export type TableAlignment = "left" | "center" | "right" | null;

export interface MarkdownTableData {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
}

export interface MarkdownTable extends MarkdownTableData {
  /** Start character offset of the header line in the document. */
  from: number;
  /** End character offset of the last table line in the document (excluding trailing newline). */
  to: number;
  /** 1-based line number of the header line. */
  startLine: number;
  /** 1-based line number of the last table line. */
  endLine: number;
}

function computeFencedLines(lines: string[]): boolean[] {
  const inFence: boolean[] = new Array(lines.length).fill(false);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenceLen === 0) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        const marker = open[1];
        const rest = line.slice(open[0].length);
        if (marker[0] !== "`" || !rest.includes("`")) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          inFence[i] = true;
        }
      }
    } else {
      inFence[i] = true;
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
    }
  }

  return inFence;
}

function isEscaped(text: string, index: number, minIndex: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= minIndex && text[pos] === "\\") {
    backslashes++;
    pos--;
  }
  return backslashes % 2 === 1;
}

function findMatchingBackticks(
  text: string,
  from: number,
  end: number,
  tickCount: number,
): number {
  let i = from;
  while (i < end) {
    if (text[i] === "`") {
      let tickEnd = i;
      while (tickEnd < end && text[tickEnd] === "`") {
        tickEnd++;
      }
      if (tickEnd - i === tickCount) {
        return tickEnd;
      }
      i = tickEnd;
    } else {
      i++;
    }
  }
  return -1;
}

/** Splits a GFM table row on unescaped `|` characters outside inline backtick code spans.
 *  Ignores one optional leading `|` and one optional unescaped trailing `|`, trims cells,
 *  and unescapes `\|` to `|`. */
export function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return [];
  }

  let start = 0;
  let end = trimmed.length;
  if (trimmed[start] === "|") {
    start++;
  }
  if (
    end > start &&
    trimmed[end - 1] === "|" &&
    !isEscaped(trimmed, end - 1, start)
  ) {
    end--;
  }
  if (start === 1 && end === 1 && trimmed === "|") {
    return [];
  }

  const cells: string[] = [];
  let cellStart = start;
  let i = start;

  while (i < end) {
    const ch = trimmed[i];
    if (ch === "`" && !isEscaped(trimmed, i, start)) {
      let tickEnd = i;
      while (tickEnd < end && trimmed[tickEnd] === "`") {
        tickEnd++;
      }
      const closeEnd = findMatchingBackticks(trimmed, tickEnd, end, tickEnd - i);
      i = closeEnd !== -1 ? closeEnd : tickEnd;
      continue;
    }
    if (ch === "|" && !isEscaped(trimmed, i, start)) {
      cells.push(trimmed.slice(cellStart, i).trim().replace(/\\\|/g, "|"));
      cellStart = i + 1;
    }
    i++;
  }

  cells.push(trimmed.slice(cellStart, end).trim().replace(/\\\|/g, "|"));
  return cells;
}

const SEPARATOR_CELL_RE = /^:?-{1,}:?$/;

/** Parses a GFM table separator row into column alignments, or returns null if invalid. */
export function parseTableSeparator(line: string): TableAlignment[] | null {
  if (!line.includes("|")) {
    return null;
  }

  const cells = splitTableRow(line);
  if (cells.length === 0) {
    return null;
  }

  const alignments: TableAlignment[] = [];
  for (const cell of cells) {
    if (!SEPARATOR_CELL_RE.test(cell)) {
      return null;
    }
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) {
      alignments.push("center");
    } else if (left) {
      alignments.push("left");
    } else if (right) {
      alignments.push("right");
    } else {
      alignments.push(null);
    }
  }

  return alignments;
}

const DETAILS_OR_SUMMARY_RE = /^[ \t]*<\/?(?:details|summary)(?:[ \t>]|$)/i;
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const BLOCKQUOTE_RE = /^ {0,3}>/;
const LIST_MARKER_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;

function isNonTableLine(line: string): boolean {
  if (line.trim().length === 0) return true;
  if (!line.includes("|")) return true;
  if (DETAILS_OR_SUMMARY_RE.test(line)) return true;
  if (ATX_HEADING_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (LIST_MARKER_RE.test(line)) return true;
  return false;
}

function normalizeRow(cells: string[], colCount: number): string[] {
  if (cells.length === colCount) {
    return cells;
  }
  if (cells.length > colCount) {
    return cells.slice(0, colCount);
  }
  const padded = [...cells];
  while (padded.length < colCount) {
    padded.push("");
  }
  return padded;
}

/** Finds all GFM Markdown tables in `doc` outside fenced code blocks. */
export function findTables(doc: string): MarkdownTable[] {
  const rawLines = doc.split("\n");
  const lines = rawLines.map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  const inFence = computeFencedLines(lines);

  const lineStarts: number[] = new Array(rawLines.length);
  const lineEnds: number[] = new Array(rawLines.length);
  let offset = 0;
  for (let i = 0; i < rawLines.length; i++) {
    lineStarts[i] = offset;
    lineEnds[i] = offset + lines[i].length;
    offset += rawLines[i].length + 1;
  }

  const tables: MarkdownTable[] = [];
  let i = 0;

  while (i + 1 < lines.length) {
    if (inFence[i] || inFence[i + 1] || isNonTableLine(lines[i])) {
      i++;
      continue;
    }

    const alignments = parseTableSeparator(lines[i + 1]);
    if (alignments === null) {
      i++;
      continue;
    }

    const headers = splitTableRow(lines[i]);
    if (headers.length !== alignments.length) {
      i++;
      continue;
    }

    const colCount = headers.length;
    const rows: string[][] = [];
    let endIdx = i + 1;

    for (let j = i + 2; j < lines.length; j++) {
      if (inFence[j] || isNonTableLine(lines[j])) {
        break;
      }
      rows.push(normalizeRow(splitTableRow(lines[j]), colCount));
      endIdx = j;
    }

    tables.push({
      headers,
      alignments,
      rows,
      from: lineStarts[i],
      to: lineEnds[endIdx],
      startLine: i + 1,
      endLine: endIdx + 1,
    });

    i = endIdx + 1;
  }

  return tables;
}

function escapeUnescapedPipes(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "|" && !isEscaped(text, i, 0)) {
      out += "\\|";
    } else {
      out += text[i];
    }
  }
  return out;
}

function sanitizeCell(value: string): string {
  const singleLine = value.replace(/\r\n|\r|\n/g, " ");
  return escapeUnescapedPipes(singleLine).trim();
}

function formatAlignment(alignment: TableAlignment): string {
  switch (alignment) {
    case "left":
      return ":---";
    case "center":
      return ":---:";
    case "right":
      return "---:";
    default:
      return "---";
  }
}

function formatRow(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

/** Serializes a table to canonical GFM Markdown. */
export function serializeTable(table: MarkdownTableData): string {
  const colCount = Math.max(1, table.headers.length);

  const headers: string[] = [];
  const separator: string[] = [];
  for (let c = 0; c < colCount; c++) {
    headers.push(sanitizeCell(table.headers[c] ?? ""));
    separator.push(formatAlignment(table.alignments[c] ?? null));
  }

  const lines: string[] = [formatRow(headers), formatRow(separator)];
  for (const row of table.rows) {
    const cells: string[] = [];
    for (let c = 0; c < colCount; c++) {
      cells.push(sanitizeCell(row[c] ?? ""));
    }
    lines.push(formatRow(cells));
  }

  return lines.join("\n");
}

function cloneTable(table: MarkdownTableData): MarkdownTableData {
  return {
    headers: [...table.headers],
    alignments: [...table.alignments],
    rows: table.rows.map((row) => [...row]),
  };
}

/** Returns a new table with the cell at `(rowIndex, colIndex)` updated (`rowIndex === -1` for header). */
export function updateTableCell(
  table: MarkdownTableData,
  rowIndex: number,
  colIndex: number,
  value: string,
): MarkdownTableData {
  const next = cloneTable(table);
  if (colIndex < 0) {
    return next;
  }

  if (rowIndex === -1) {
    if (colIndex < next.headers.length) {
      next.headers[colIndex] = value;
    }
    return next;
  }

  if (rowIndex >= 0 && rowIndex < next.rows.length) {
    if (colIndex < next.headers.length) {
      while (next.rows[rowIndex].length < next.headers.length) {
        next.rows[rowIndex].push("");
      }
      next.rows[rowIndex][colIndex] = value;
    } else if (colIndex < next.rows[rowIndex].length) {
      next.rows[rowIndex][colIndex] = value;
    }
  }

  return next;
}

/** Inserts an empty body row after `afterRowIndex` (`-1` inserts as the first body row). */
export function insertTableRow(
  table: MarkdownTableData,
  afterRowIndex: number,
): MarkdownTableData {
  const next = cloneTable(table);
  const insertAt = Math.max(0, Math.min(next.rows.length, afterRowIndex + 1));
  next.rows.splice(insertAt, 0, new Array(next.headers.length).fill(""));
  return next;
}

/** Removes body row `rowIndex` when in bounds; leaves headers intact. */
export function deleteTableRow(
  table: MarkdownTableData,
  rowIndex: number,
): MarkdownTableData {
  const next = cloneTable(table);
  if (rowIndex >= 0 && rowIndex < next.rows.length) {
    next.rows.splice(rowIndex, 1);
  }
  return next;
}

/** Inserts an empty column after `afterColIndex` (`-1` inserts as the first column). */
export function insertTableColumn(
  table: MarkdownTableData,
  afterColIndex: number,
): MarkdownTableData {
  const next = cloneTable(table);
  const colCount = next.headers.length;
  const insertAt = Math.max(0, Math.min(colCount, afterColIndex + 1));

  next.headers.splice(insertAt, 0, "");
  while (next.alignments.length < colCount) {
    next.alignments.push(null);
  }
  next.alignments.splice(insertAt, 0, null);
  for (const row of next.rows) {
    while (row.length < colCount) {
      row.push("");
    }
    row.splice(insertAt, 0, "");
  }

  return next;
}

/** Removes column `colIndex` when `headers.length > 1` and `colIndex` is in bounds. */
export function deleteTableColumn(
  table: MarkdownTableData,
  colIndex: number,
): MarkdownTableData {
  const next = cloneTable(table);
  if (
    next.headers.length <= 1 ||
    colIndex < 0 ||
    colIndex >= next.headers.length
  ) {
    return next;
  }

  next.headers.splice(colIndex, 1);
  if (colIndex < next.alignments.length) {
    next.alignments.splice(colIndex, 1);
  }
  for (const row of next.rows) {
    if (colIndex < row.length) {
      row.splice(colIndex, 1);
    }
  }

  return next;
}

/** Creates a serialized starter GFM table with `cols` columns and `rows` empty body rows. */
export function createStarterTable(cols = 2, rows = 2): string {
  const colCount = Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : 2;
  const rowCount = Number.isFinite(rows) ? Math.max(1, Math.floor(rows)) : 2;
  const headers = Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  const alignments: TableAlignment[] = new Array(colCount).fill(null);
  const bodyRows = Array.from({ length: rowCount }, () =>
    new Array(colCount).fill(""),
  );
  return serializeTable({ headers, alignments, rows: bodyRows });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function findClosingBracket(text: string, openBracket: number): number {
  let depth = 1;
  let i = openBracket + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "`" && !isEscaped(text, i, 0)) {
      let tickEnd = i;
      while (tickEnd < text.length && text[tickEnd] === "`") {
        tickEnd++;
      }
      const close = findMatchingBackticks(
        text,
        tickEnd,
        text.length,
        tickEnd - i,
      );
      i = close !== -1 ? close : tickEnd;
      continue;
    }
    if (ch === "[" && !isEscaped(text, i, 0)) {
      depth++;
    } else if (ch === "]" && !isEscaped(text, i, 0)) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function parseLinkDestination(
  text: string,
  openParen: number,
): { rawUrl: string; closeParen: number } | null {
  let pos = openParen + 1;
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
  }
  if (pos >= text.length) return null;

  let rawUrl = "";
  if (text[pos] === "<") {
    const start = pos + 1;
    let k = start;
    let found = -1;
    while (k < text.length) {
      if (text[k] === "<" && !isEscaped(text, k, 0)) return null;
      if (text[k] === ">" && !isEscaped(text, k, 0)) {
        found = k;
        break;
      }
      k++;
    }
    if (found === -1) return null;
    rawUrl = text.slice(start, found).trim();
    pos = found + 1;
  } else {
    const start = pos;
    let parenDepth = 0;
    while (pos < text.length) {
      const ch = text[pos];
      if (ch === " " || ch === "\t") break;
      if (ch === "(" && !isEscaped(text, pos, 0)) {
        parenDepth++;
      } else if (ch === ")" && !isEscaped(text, pos, 0)) {
        if (parenDepth === 0) break;
        parenDepth--;
      }
      pos++;
    }
    if (parenDepth !== 0 || pos === start) return null;
    rawUrl = text.slice(start, pos).trim();
  }

  let wsCount = 0;
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
    wsCount++;
  }

  if (pos < text.length && text[pos] === ")") {
    return { rawUrl, closeParen: pos };
  }

  if (wsCount > 0 && pos < text.length) {
    const quote = text[pos];
    if (quote === '"' || quote === "'" || quote === "(") {
      const endChar = quote === "(" ? ")" : quote;
      pos++;
      let foundEnd = false;
      while (pos < text.length) {
        if (text[pos] === endChar && !isEscaped(text, pos, 0)) {
          pos++;
          foundEnd = true;
          break;
        }
        pos++;
      }
      if (!foundEnd) return null;
      while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) {
        pos++;
      }
      if (pos < text.length && text[pos] === ")") {
        return { rawUrl, closeParen: pos };
      }
    }
  }

  return null;
}

function findClosingDelimiter(
  text: string,
  from: number,
  delim: "**" | "*" | "~~",
): number {
  const delimChar = delim[0];
  let i = from;

  while (i < text.length) {
    const ch = text[i];
    if (ch === "`" && !isEscaped(text, i, 0)) {
      let tickEnd = i;
      while (tickEnd < text.length && text[tickEnd] === "`") {
        tickEnd++;
      }
      const close = findMatchingBackticks(
        text,
        tickEnd,
        text.length,
        tickEnd - i,
      );
      i = close !== -1 ? close : tickEnd;
      continue;
    }

    if (ch === delimChar) {
      let runEnd = i;
      while (runEnd < text.length && text[runEnd] === delimChar) {
        runEnd++;
      }
      const runLen = runEnd - i;
      const canClose = i > from && !/\s/.test(text[i - 1]);

      if (delim === "~~") {
        if (runLen >= 2 && canClose) {
          return i;
        }
      } else if (delim === "**") {
        if (runLen >= 2 && canClose) {
          // For `***` (e.g. `**bold *italic***`), leave the first `*` inside.
          return runLen === 3 ? i + 1 : i;
        }
      } else {
        // delim === "*"
        if (runLen === 1 && canClose) {
          return i;
        }
        if (runLen >= 3 && canClose) {
          // Keep inner `**` inside (e.g. `*italic **bold***`).
          return runEnd - 1;
        }
      }

      i = runEnd;
      continue;
    }

    i++;
  }

  return -1;
}

function renderInline(
  text: string,
  allowLinks: boolean,
  pageLinksByFrom: Map<number, PageLink>,
  baseOffset: number,
): string {
  let out = "";
  let i = 0;

  while (i < text.length) {
    const absIdx = baseOffset + i;

    // 1. Page links `[[target]]` / `[[target|label]]`
    if (allowLinks) {
      const pl = pageLinksByFrom.get(absIdx);
      if (pl && pl.to <= baseOffset + text.length) {
        out += `<span class="table-page-link" data-page-target="${escapeHtml(pl.target)}">${escapeHtml(pl.displayText)}</span>`;
        i = pl.to - baseOffset;
        continue;
      }
    }

    const ch = text[i];

    // 2. Inline code spans `` `code` ``
    if (ch === "`") {
      let tickEnd = i;
      while (tickEnd < text.length && text[tickEnd] === "`") {
        tickEnd++;
      }
      const tickCount = tickEnd - i;
      const closeEnd = findMatchingBackticks(
        text,
        tickEnd,
        text.length,
        tickCount,
      );
      if (closeEnd !== -1) {
        let inner = text.slice(tickEnd, closeEnd - tickCount);
        if (
          inner.length >= 2 &&
          inner.startsWith(" ") &&
          inner.endsWith(" ") &&
          inner.trim().length > 0
        ) {
          inner = inner.slice(1, -1);
        }
        out += `<code>${escapeHtml(inner)}</code>`;
        i = closeEnd;
        continue;
      }
      out += escapeHtml(text.slice(i, tickEnd));
      i = tickEnd;
      continue;
    }

    // 3. Markdown links `[label](url)`
    if (
      allowLinks &&
      ch === "[" &&
      !(i > 0 && text[i - 1] === "!") &&
      !(i + 1 < text.length && text[i + 1] === "[")
    ) {
      const closeBracket = findClosingBracket(text, i);
      if (
        closeBracket !== -1 &&
        closeBracket + 1 < text.length &&
        text[closeBracket + 1] === "("
      ) {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest !== null) {
          const href = hrefOf(dest.rawUrl);
          if (!isBlockedLink(href)) {
            const label = text.slice(i + 1, closeBracket);
            const escapedHref = escapeHtml(href);
            const renderedLabel = renderInline(
              label,
              false,
              pageLinksByFrom,
              baseOffset + i + 1,
            );
            out += `<a href="${escapedHref}" data-table-link="${escapedHref}">${renderedLabel}</a>`;
          } else {
            out += escapeHtml(text.slice(i, dest.closeParen + 1));
          }
          i = dest.closeParen + 1;
          continue;
        }
      }
    }

    // 4. Bold `**text**`
    if (
      ch === "*" &&
      i + 1 < text.length &&
      text[i + 1] === "*" &&
      i + 2 < text.length &&
      !/\s/.test(text[i + 2])
    ) {
      const close = findClosingDelimiter(text, i + 2, "**");
      if (close !== -1) {
        const inner = text.slice(i + 2, close);
        out += `<strong>${renderInline(inner, allowLinks, pageLinksByFrom, baseOffset + i + 2)}</strong>`;
        i = close + 2;
        continue;
      }
    }

    // 5. Strikethrough `~~text~~`
    if (
      ch === "~" &&
      i + 1 < text.length &&
      text[i + 1] === "~" &&
      i + 2 < text.length &&
      !/\s/.test(text[i + 2])
    ) {
      const close = findClosingDelimiter(text, i + 2, "~~");
      if (close !== -1) {
        const inner = text.slice(i + 2, close);
        out += `<del>${renderInline(inner, allowLinks, pageLinksByFrom, baseOffset + i + 2)}</del>`;
        i = close + 2;
        continue;
      }
    }

    // 6. Italic `*text*`
    if (
      ch === "*" &&
      !(i + 1 < text.length && text[i + 1] === "*") &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const close = findClosingDelimiter(text, i + 1, "*");
      if (close !== -1) {
        const inner = text.slice(i + 1, close);
        out += `<em>${renderInline(inner, allowLinks, pageLinksByFrom, baseOffset + i + 1)}</em>`;
        i = close + 1;
        continue;
      }
    }

    out += escapeHtml(ch);
    i++;
  }

  return out;
}

/** Safely renders inline Markdown inside a table cell to HTML.
 *  All raw HTML is escaped; only inline code, safe links, page links, bold, italic, and strikethrough are rendered. */
export function renderTableCellHtml(cellText: string): string {
  const pageLinks = findPageLinks(cellText);
  const pageLinksByFrom = new Map<number, PageLink>();
  for (const link of pageLinks) {
    pageLinksByFrom.set(link.from, link);
  }
  return renderInline(cellText, true, pageLinksByFrom, 0);
}
