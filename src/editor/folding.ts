import type { FoldKey } from "../core/fold-state";
import { parseListItem } from "./lists";

export interface Range {
  from: number;
  to: number;
}

export const NEAR = 50;

function splitLinesWithEnds(doc: string): { lines: string[]; ends: number[] } {
  const lines = doc.split("\n");
  const ends: number[] = new Array(lines.length);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    offset += lines[i].length;
    ends[i] = offset;
    offset += 1; // newline
  }
  return { lines, ends };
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
        // Backtick info strings cannot contain backticks in CommonMark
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

function headingLevel(line: string): number | null {
  const m = /^ {0,3}(#{1,6})(?: |$)/.exec(line);
  return m ? m[1].length : null;
}

/** Heading (ATX, outside fenced code): from the end of its line to the end of its section (before the next heading
 *  of the same or a higher level), without trailing blank lines. null if the section is empty or the line isn't a heading. */
export function headingFoldRange(doc: string, line: number): Range | null {
  const { lines, ends } = splitLinesWithEnds(doc);
  if (line < 1 || line > lines.length) return null;

  const inFence = computeFencedLines(lines);
  const idx = line - 1;
  if (inFence[idx]) return null;

  const level = headingLevel(lines[idx]);
  if (level === null) return null;

  let endIdx = lines.length - 1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (inFence[i]) continue;
    const nextLevel = headingLevel(lines[i]);
    if (nextLevel !== null && nextLevel <= level) {
      endIdx = i - 1;
      break;
    }
  }

  while (endIdx > idx && lines[endIdx].trim() === "") {
    endIdx--;
  }

  if (endIdx <= idx) return null;
  return { from: ends[idx], to: ends[endIdx] };
}

/** List item: from the end of its line to the end of its last child (following non-blank lines indented deeper). null without children. */
export function listFoldRange(doc: string, line: number): Range | null {
  const { lines, ends } = splitLinesWithEnds(doc);
  if (line < 1 || line > lines.length) return null;

  const inFence = computeFencedLines(lines);
  const idx = line - 1;
  if (inFence[idx]) return null;

  const item = parseListItem(lines[idx]);
  if (!item) return null;

  let lastChildIdx = idx;
  for (let i = idx + 1; i < lines.length; i++) {
    if (lines[i].trim() === "") break;
    const lead = lines[i].match(/^ */)![0].length;
    if (lead > item.indent) {
      lastChildIdx = i;
    } else {
      break;
    }
  }

  if (lastChildIdx <= idx) return null;
  return { from: ends[idx], to: ends[lastChildIdx] };
}

/** Heading first, then list item. */
export function foldRangeAt(doc: string, line: number): Range | null {
  return headingFoldRange(doc, line) ?? listFoldRange(doc, line);
}

/** Sorted, unique, in-range fold keys. */
export function makeFoldKeys(doc: string, lines: number[]): FoldKey[] {
  const docLines = doc.split("\n");
  const unique = new Set<number>();
  for (const n of lines) {
    if (Number.isInteger(n) && n >= 1 && n <= docLines.length) {
      unique.add(n);
    }
  }
  return [...unique]
    .sort((a, b) => a - b)
    .map((line) => ({ line, text: docLines[line - 1] }));
}

/** Lines to fold again: the same line if its text still matches, else the nearest line with that text within NEAR lines (earlier on a tie). */
export function resolveFoldKeys(doc: string, keys: FoldKey[]): number[] {
  const docLines = doc.split("\n");
  const matched = new Set<number>();

  for (const key of keys) {
    const target = key.line;
    if (
      target >= 1 &&
      target <= docLines.length &&
      docLines[target - 1] === key.text
    ) {
      matched.add(target);
      continue;
    }

    for (let d = 1; d <= NEAR; d++) {
      const earlier = target - d;
      if (
        earlier >= 1 &&
        earlier <= docLines.length &&
        docLines[earlier - 1] === key.text
      ) {
        matched.add(earlier);
        break;
      }
      const later = target + d;
      if (
        later >= 1 &&
        later <= docLines.length &&
        docLines[later - 1] === key.text
      ) {
        matched.add(later);
        break;
      }
    }
  }

  return [...matched].sort((a, b) => a - b);
}
