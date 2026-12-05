import { type ListItem, parseListItem, type TextState } from "./lists";

export type ListType = "bullet" | "number" | "check";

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
  const firstLine = Math.max(0, Math.min(fromLC.line, lines.length - 1));
  lastLine = Math.max(firstLine, Math.min(lastLine, lines.length - 1));
  return { firstLine, lastLine, fromLC, toLC };
}

function adjustColForPrefixChange(
  col: number,
  oldPrefixLen: number,
  newPrefixLen: number,
): number {
  if (col === 0) return 0;
  if (col >= oldPrefixLen) return col + (newPrefixLen - oldPrefixLen);
  return Math.min(col, newPrefixLen);
}

function countStarsLeft(doc: string, pos: number): number {
  let count = 0;
  while (pos - 1 - count >= 0 && doc[pos - 1 - count] === "*") {
    count++;
  }
  return count;
}

function countStarsRight(doc: string, pos: number): number {
  let count = 0;
  while (pos + count < doc.length && doc[pos + count] === "*") {
    count++;
  }
  return count;
}

function hasStarMark(starCount: number, mark: "*" | "**"): boolean {
  if (mark === "**") return starCount >= 2;
  return starCount === 1 || starCount >= 3;
}

/** Bold "**", italic "*", strikethrough "~~". null for a selection over several lines. */
export function toggleInline(
  s: TextState,
  mark: "**" | "*" | "~~",
): TextState | null {
  const mLen = mark.length;
  if (s.from === s.to) {
    const doc =
      s.doc.slice(0, s.from) + mark + mark + s.doc.slice(s.from);
    const pos = s.from + mLen;
    return { doc, from: pos, to: pos };
  }

  const rawSelected = s.doc.slice(s.from, s.to);
  if (rawSelected.includes("\n")) return null;

  let innerFrom = s.from;
  let innerTo = s.to;
  while (innerFrom < innerTo && s.doc[innerFrom] === " ") innerFrom++;
  while (innerTo > innerFrom && s.doc[innerTo - 1] === " ") innerTo--;

  if (innerFrom === innerTo) {
    const doc =
      s.doc.slice(0, innerFrom) + mark + mark + s.doc.slice(innerFrom);
    const pos = innerFrom + mLen;
    return { doc, from: pos, to: pos };
  }

  const innerText = s.doc.slice(innerFrom, innerTo);

  if (mark === "~~") {
    const wrappedOutside =
      innerFrom >= 2 &&
      s.doc.slice(innerFrom - 2, innerFrom) === "~~" &&
      s.doc.slice(innerTo, innerTo + 2) === "~~";
    if (wrappedOutside) {
      const doc =
        s.doc.slice(0, innerFrom - 2) + innerText + s.doc.slice(innerTo + 2);
      return { doc, from: innerFrom - 2, to: innerTo - 2 };
    }

    const wrappedInside =
      innerText.length >= 4 &&
      innerText.startsWith("~~") &&
      innerText.endsWith("~~");
    if (wrappedInside) {
      const unwrapped = innerText.slice(2, -2);
      const doc =
        s.doc.slice(0, innerFrom) + unwrapped + s.doc.slice(innerTo);
      return { doc, from: innerFrom, to: innerTo - 4 };
    }

    const doc =
      s.doc.slice(0, innerFrom) +
      "~~" +
      innerText +
      "~~" +
      s.doc.slice(innerTo);
    return { doc, from: innerFrom + 2, to: innerTo + 2 };
  }

  // "*" or "**": distinguish italic (1), bold (2), both (3) by counting stars
  const outerStars = Math.min(
    countStarsLeft(s.doc, innerFrom),
    countStarsRight(s.doc, innerTo),
  );
  if (hasStarMark(outerStars, mark)) {
    const doc =
      s.doc.slice(0, innerFrom - mLen) +
      innerText +
      s.doc.slice(innerTo + mLen);
    return { doc, from: innerFrom - mLen, to: innerTo - mLen };
  }

  let leftIn = 0;
  while (leftIn < innerText.length && innerText[leftIn] === "*") leftIn++;
  let rightIn = 0;
  while (
    rightIn < innerText.length - leftIn &&
    innerText[innerText.length - 1 - rightIn] === "*"
  ) {
    rightIn++;
  }
  const innerStars = Math.min(leftIn, rightIn);
  if (innerStars > 0 && hasStarMark(innerStars, mark)) {
    const unwrapped = innerText.slice(mLen, innerText.length - mLen);
    const doc =
      s.doc.slice(0, innerFrom) + unwrapped + s.doc.slice(innerTo);
    return { doc, from: innerFrom, to: innerTo - 2 * mLen };
  }

  const doc =
    s.doc.slice(0, innerFrom) +
    mark +
    innerText +
    mark +
    s.doc.slice(innerTo);
  return { doc, from: innerFrom + mLen, to: innerTo + mLen };
}

/** 1–3: make each selected line (not list items) that heading level; 0: normal text. */
export function setHeading(s: TextState, level: 0 | 1 | 2 | 3): TextState {
  const { lines, starts } = splitDoc(s.doc);
  const { firstLine, lastLine, fromLC, toLC } = selectedLineRange(
    lines,
    starts,
    s.from,
    s.to,
  );
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];
  const newPrefix = level === 0 ? "" : "#".repeat(level) + " ";

  for (let i = firstLine; i <= lastLine; i++) {
    if (parseListItem(lines[i]) !== null) continue;
    const match = /^(#{1,6})(?: +|$)/.exec(lines[i]);
    const oldPrefixLen = match ? match[0].length : 0;
    if (oldPrefixLen === 0 && newPrefix.length === 0) continue;

    lines[i] = newPrefix + lines[i].slice(oldPrefixLen);
    for (const lc of tracked) {
      if (lc.line === i) {
        lc.col = adjustColForPrefixChange(lc.col, oldPrefixLen, newPrefix.length);
      }
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

function itemKind(item: ListItem): ListType {
  if (item.checkbox !== null) return "check";
  if (item.number !== null) return "number";
  return "bullet";
}

/** Turn each selected non-blank line into that kind of item, or back into plain text if all already are. */
export function setListType(s: TextState, type: ListType): TextState {
  const { lines, starts } = splitDoc(s.doc);
  const { firstLine, lastLine, fromLC, toLC } = selectedLineRange(
    lines,
    starts,
    s.from,
    s.to,
  );
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];

  const nonBlank: number[] = [];
  for (let i = firstLine; i <= lastLine; i++) {
    if (lines[i].trim().length > 0) nonBlank.push(i);
  }
  if (nonBlank.length === 0) return s;

  const allAlready = nonBlank.every((i) => {
    const item = parseListItem(lines[i]);
    return item !== null && itemKind(item) === type;
  });

  if (allAlready) {
    for (const i of nonBlank) {
      const item = parseListItem(lines[i])!;
      lines[i] = lines[i].slice(item.contentStart);
      for (const lc of tracked) {
        if (lc.line === i) {
          lc.col = adjustColForPrefixChange(lc.col, item.contentStart, 0);
        }
      }
    }
  } else {
    const counters = new Map<number, number>();
    for (const i of nonBlank) {
      const item = parseListItem(lines[i]);
      let indent = 0;
      let oldPrefixLen = 0;
      let existingBox: string | null = null;

      if (item !== null) {
        indent = item.indent;
        oldPrefixLen = item.contentStart;
        existingBox = item.checkbox;
      } else {
        const hm = /^(#{1,6})(?: +|$)/.exec(lines[i]);
        oldPrefixLen = hm ? hm[0].length : 0;
      }

      const indentStr = " ".repeat(indent);
      let newPrefix: string;
      if (type === "bullet") {
        newPrefix = `${indentStr}- `;
      } else if (type === "check") {
        newPrefix = `${indentStr}- ${existingBox ?? "[ ]"} `;
      } else {
        for (const key of counters.keys()) {
          if (key > indent) counters.delete(key);
        }
        const nextNum = (counters.get(indent) ?? 0) + 1;
        counters.set(indent, nextNum);
        newPrefix = `${indentStr}${nextNum}. `;
      }

      lines[i] = newPrefix + lines[i].slice(oldPrefixLen);
      for (const lc of tracked) {
        if (lc.line === i) {
          lc.col = adjustColForPrefixChange(lc.col, oldPrefixLen, newPrefix.length);
        }
      }
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

export function formatDate(d: Date): string {
  const yyyy = String(d.getFullYear()).padStart(4, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function insertDate(s: TextState, d: Date): TextState {
  const text = formatDate(d);
  const doc = s.doc.slice(0, s.from) + text + s.doc.slice(s.to);
  const pos = s.from + text.length;
  return { doc, from: pos, to: pos };
}

function replaceNumberOnLine(
  lines: string[],
  lineIdx: number,
  newNumber: number,
  tracked: LineCol[],
): void {
  const item = parseListItem(lines[lineIdx]);
  if (!item || item.number === null || item.delim === null) return;
  if (item.number === newNumber) return;

  const newMarker = `${newNumber}${item.delim}`;
  const oldEnd = item.indent + item.marker.length;
  const delta = newMarker.length - item.marker.length;
  lines[lineIdx] =
    lines[lineIdx].slice(0, item.indent) +
    newMarker +
    lines[lineIdx].slice(oldEnd);

  if (delta !== 0) {
    for (const lc of tracked) {
      if (lc.line !== lineIdx) continue;
      if (lc.col >= oldEnd) {
        lc.col += delta;
      } else if (lc.col > item.indent) {
        lc.col = Math.min(lc.col, item.indent + newMarker.length);
      }
    }
  }
}

/** Swap the item (with its children) under the cursor with its previous / next sibling.
 *  On a list item it always returns a state (unchanged at the start or end of its list); null on other lines. */
export function moveItem(s: TextState, dir: -1 | 1): TextState | null {
  const { lines, starts } = splitDoc(s.doc);
  const fromLC = offsetToLineCol(starts, s.from);
  const toLC = offsetToLineCol(starts, s.to);
  const curStart = fromLC.line;
  const curItem = parseListItem(lines[curStart]);
  if (!curItem) return null;

  let curEnd = curStart;
  while (curEnd + 1 < lines.length) {
    const next = parseListItem(lines[curEnd + 1]);
    if (!next || next.indent <= curItem.indent) break;
    curEnd++;
  }

  let uStart: number;
  let uEnd: number;
  let lStart: number;
  let lEnd: number;

  if (dir === -1) {
    let sibStart = -1;
    for (let i = curStart - 1; i >= 0; i--) {
      const item = parseListItem(lines[i]);
      if (!item || item.indent < curItem.indent) break;
      if (item.indent === curItem.indent) {
        sibStart = i;
        break;
      }
    }
    if (sibStart === -1) return s;
    uStart = sibStart;
    uEnd = curStart - 1;
    lStart = curStart;
    lEnd = curEnd;
  } else {
    const nextIdx = curEnd + 1;
    if (nextIdx >= lines.length) return s;
    const nextItem = parseListItem(lines[nextIdx]);
    if (!nextItem || nextItem.indent !== curItem.indent) return s;
    let sibEnd = nextIdx;
    while (sibEnd + 1 < lines.length) {
      const child = parseListItem(lines[sibEnd + 1]);
      if (!child || child.indent <= curItem.indent) break;
      sibEnd++;
    }
    uStart = curStart;
    uEnd = curEnd;
    lStart = nextIdx;
    lEnd = sibEnd;
  }

  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];
  const uHead = parseListItem(lines[uStart])!;
  const lHead = parseListItem(lines[lStart])!;
  if (uHead.number !== null && lHead.number !== null) {
    const uNum = uHead.number;
    const lNum = lHead.number;
    replaceNumberOnLine(lines, uStart, lNum, tracked);
    replaceNumberOnLine(lines, lStart, uNum, tracked);
  }

  const upperLen = uEnd - uStart + 1;
  const lowerLen = lEnd - lStart + 1;
  const upperSlice = lines.slice(uStart, uEnd + 1);
  const lowerSlice = lines.slice(lStart, lEnd + 1);
  lines.splice(uStart, upperLen + lowerLen, ...lowerSlice, ...upperSlice);

  for (const lc of tracked) {
    if (lc.line >= uStart && lc.line <= uEnd) {
      lc.line += lowerLen;
    } else if (lc.line >= lStart && lc.line <= lEnd) {
      lc.line -= upperLen;
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}
