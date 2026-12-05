export interface TextState {
  doc: string;
  from: number;
  to: number;
}

export interface ListItem {
  indent: number;
  marker: string;
  checkbox: string | null;
  contentStart: number;
  number: number | null;
  delim: string | null;
}

interface LineCol {
  line: number;
  col: number;
}

export function parseListItem(line: string): ListItem | null {
  const match = /^( *)([-*+]|(\d+)([.)]))( |$)/.exec(line);
  if (!match) return null;

  const indent = match[1].length;
  const marker = match[2];
  const number = match[3] !== undefined ? Number(match[3]) : null;
  const delim = match[4] ?? null;
  const afterMarker = indent + marker.length;

  if (match[5] === "") {
    return {
      indent,
      marker,
      checkbox: null,
      contentStart: afterMarker,
      number,
      delim,
    };
  }

  const afterSpace = afterMarker + 1;
  const cbMatch = /^(\[[ xX]\])( |$)/.exec(line.slice(afterSpace));
  if (cbMatch) {
    return {
      indent,
      marker,
      checkbox: cbMatch[1],
      contentStart: afterSpace + 3 + cbMatch[2].length,
      number,
      delim,
    };
  }

  return {
    indent,
    marker,
    checkbox: null,
    contentStart: afterSpace,
    number,
    delim,
  };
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

function selectedLineRange(
  lines: string[],
  starts: number[],
  from: number,
  to: number,
): { firstLine: number; lastLine: number; fromLC: LineCol; toLC: LineCol } {
  const fromLC = offsetToLineCol(starts, from);
  const toLC = offsetToLineCol(starts, to);
  let lastLine = toLC.line;
  if (to > from && toLC.col === 0 && lastLine > fromLC.line) {
    lastLine--;
  }
  // Ensure bounds
  const firstLine = Math.max(0, Math.min(fromLC.line, lines.length - 1));
  lastLine = Math.max(firstLine, Math.min(lastLine, lines.length - 1));
  return { firstLine, lastLine, fromLC, toLC };
}

/** Find the full numbered run at `indent` containing `seedLine`. */
function findNumberedRun(
  lines: string[],
  seedLine: number,
  indent: number,
): number[] {
  const seed = parseListItem(lines[seedLine]);
  if (!seed || seed.number === null || seed.indent !== indent) return [];

  const run: number[] = [seedLine];

  // Scan upward: allow children (list items with indent > target), stop at anything else
  for (let i = seedLine - 1; i >= 0; i--) {
    const item = parseListItem(lines[i]);
    if (!item) break;
    if (item.indent > indent) continue;
    if (item.indent < indent) break;
    if (item.number === null) break;
    run.unshift(i);
  }

  // Scan downward
  for (let i = seedLine + 1; i < lines.length; i++) {
    const item = parseListItem(lines[i]);
    if (!item) break;
    if (item.indent > indent) continue;
    if (item.indent < indent) break;
    if (item.number === null) break;
    run.push(i);
  }

  return run;
}

/** Find the nearest numbered item at `indent` searching in `dir` (-1 or +1) from `startLine`, skipping deeper list children. */
function findNearestNumbered(
  lines: string[],
  startLine: number,
  dir: -1 | 1,
  indent: number,
): number | null {
  for (let i = startLine; i >= 0 && i < lines.length; i += dir) {
    const item = parseListItem(lines[i]);
    if (!item) return null;
    if (item.indent > indent) continue;
    if (item.indent < indent) return null;
    if (item.number === null) return null;
    return i;
  }
  return null;
}

function renumberRun(
  lines: string[],
  run: number[],
  startNumber: number,
  tracked: LineCol[],
): void {
  for (let k = 0; k < run.length; k++) {
    const lineIdx = run[k];
    const item = parseListItem(lines[lineIdx]);
    if (!item || item.number === null || item.delim === null) continue;
    const desired = startNumber + k;
    if (item.number === desired) continue;

    const newMarker = `${desired}${item.delim}`;
    const oldMarkerEnd = item.indent + item.marker.length;
    const delta = newMarker.length - item.marker.length;
    lines[lineIdx] =
      lines[lineIdx].slice(0, item.indent) +
      newMarker +
      lines[lineIdx].slice(oldMarkerEnd);

    if (delta !== 0) {
      for (const lc of tracked) {
        if (lc.line !== lineIdx) continue;
        if (lc.col >= oldMarkerEnd) {
          lc.col += delta;
        } else if (lc.col > item.indent) {
          lc.col = Math.min(lc.col, item.indent + newMarker.length);
        }
      }
    }
  }
}

function renumberTouchedRuns(
  lines: string[],
  seeds: { line: number; indent: number }[],
  movedLines: Set<number>,
  tracked: LineCol[],
): void {
  const seen = new Set<string>();
  for (const { line, indent } of seeds) {
    if (line < 0 || line >= lines.length) continue;
    const run = findNumberedRun(lines, line, indent);
    if (run.length === 0) continue;
    const key = `${indent}:${run[0]}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const firstItem = parseListItem(lines[run[0]]);
    if (!firstItem || firstItem.number === null) continue;
    const startNumber = movedLines.has(run[0]) ? 1 : firstItem.number;
    renumberRun(lines, run, startNumber, tracked);
  }
}

export function listEnter(s: TextState, unit: string): TextState | null {
  if (s.from !== s.to) return null;

  const { lines, starts } = splitDoc(s.doc);
  const lc = offsetToLineCol(starts, s.from);
  const item = parseListItem(lines[lc.line]);
  if (!item) return null;
  if (lc.col < item.contentStart) return null;

  const rest = lines[lc.line].slice(item.contentStart);
  if (rest.trim().length === 0) {
    if (item.indent > 0) {
      return listOutdent(s, unit);
    }
    // Top-level empty item: remove marker and end the list
    lines[lc.line] = "";
    const nextLC: LineCol = { line: lc.line, col: 0 };
    const doc = lines.join("\n");
    const pos = lineColToOffset(lines, nextLC);
    return { doc, from: pos, to: pos };
  }

  const before = lines[lc.line].slice(0, lc.col);
  const after = lines[lc.line].slice(lc.col);
  const indentStr = " ".repeat(item.indent);
  const nextMarker =
    item.number !== null && item.delim !== null
      ? `${item.number + 1}${item.delim}`
      : item.marker;
  const checkboxPart = item.checkbox !== null ? "[ ] " : "";
  const prefix = `${indentStr}${nextMarker} ${checkboxPart}`;

  lines.splice(lc.line, 1, before, prefix + after);
  const cursor: LineCol = { line: lc.line + 1, col: prefix.length };

  if (item.number !== null) {
    renumberTouchedRuns(
      lines,
      [{ line: lc.line, indent: item.indent }],
      new Set(),
      [cursor],
    );
  }

  const doc = lines.join("\n");
  const pos = lineColToOffset(lines, cursor);
  return { doc, from: pos, to: pos };
}

function collectMoveBlock(
  lines: string[],
  firstLine: number,
  lastLine: number,
): { endLine: number; items: ListItem[] } | null {
  const items: ListItem[] = [];
  for (let i = firstLine; i <= lastLine; i++) {
    const item = parseListItem(lines[i]);
    if (!item) return null;
    items.push(item);
  }
  const lastIndent = items[items.length - 1].indent;
  let endLine = lastLine;
  while (endLine + 1 < lines.length) {
    const nextItem = parseListItem(lines[endLine + 1]);
    if (!nextItem || nextItem.indent <= lastIndent) break;
    items.push(nextItem);
    endLine++;
  }
  return { endLine, items };
}

function applyShift(
  s: TextState,
  unit: string,
  direction: 1 | -1,
): TextState | null {
  const { lines, starts } = splitDoc(s.doc);
  const { firstLine, lastLine, fromLC, toLC } = selectedLineRange(
    lines,
    starts,
    s.from,
    s.to,
  );

  const block = collectMoveBlock(lines, firstLine, lastLine);
  if (!block) return null;

  const { endLine, items } = block;
  const firstItem = items[0];

  if (direction === 1) {
    if (firstLine === 0) return null;
    const aboveItem = parseListItem(lines[firstLine - 1]);
    if (!aboveItem || aboveItem.indent < firstItem.indent) return null;
  } else {
    for (let i = 0; i <= lastLine - firstLine; i++) {
      if (items[i].indent === 0) return null;
    }
  }

  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];
  const movedLines = new Set<number>();
  const oldIndents = new Set<number>();
  const newSeeds: { line: number; indent: number }[] = [];

  for (let i = firstLine; i <= endLine; i++) {
    const item = items[i - firstLine];
    movedLines.add(i);
    oldIndents.add(item.indent);

    if (direction === 1) {
      lines[i] = unit + lines[i];
      for (const lc of tracked) {
        if (lc.line === i) lc.col += unit.length;
      }
      if (item.number !== null) {
        newSeeds.push({ line: i, indent: item.indent + unit.length });
      }
    } else {
      const removed = Math.min(item.indent, unit.length);
      lines[i] = lines[i].slice(removed);
      for (const lc of tracked) {
        if (lc.line === i) lc.col = Math.max(0, lc.col - removed);
      }
      if (item.number !== null) {
        newSeeds.push({ line: i, indent: item.indent - removed });
      }
    }
  }

  const seeds: { line: number; indent: number }[] = [...newSeeds];
  for (const oldIndent of oldIndents) {
    const above = findNearestNumbered(lines, firstLine - 1, -1, oldIndent);
    if (above !== null) seeds.push({ line: above, indent: oldIndent });
    const below = findNearestNumbered(lines, endLine + 1, 1, oldIndent);
    if (below !== null) seeds.push({ line: below, indent: oldIndent });
  }

  renumberTouchedRuns(lines, seeds, movedLines, tracked);

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

export function listIndent(s: TextState, unit: string): TextState | null {
  return applyShift(s, unit, 1);
}

export function listOutdent(s: TextState, unit: string): TextState | null {
  return applyShift(s, unit, -1);
}

export function listBackspace(s: TextState, unit: string): TextState | null {
  if (s.from !== s.to) return null;

  const { lines, starts } = splitDoc(s.doc);
  const lc = offsetToLineCol(starts, s.from);
  const item = parseListItem(lines[lc.line]);
  if (!item) return null;
  if (lc.col !== item.contentStart) return null;

  if (item.indent > 0) {
    return listOutdent(s, unit);
  }

  lines[lc.line] = lines[lc.line].slice(item.contentStart);
  const nextLC: LineCol = { line: lc.line, col: 0 };
  const doc = lines.join("\n");
  const pos = lineColToOffset(lines, nextLC);
  return { doc, from: pos, to: pos };
}
