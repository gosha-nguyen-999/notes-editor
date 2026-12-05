import { foldText } from "../core/fold";
import { findMatches, type Range } from "../core/search";
import { findToggles } from "./toggles";

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

const WORD_CHAR_RE = /^[\p{L}\p{N}\p{M}_]$/u;
const COMBINING_MARK_RE = /^\p{M}$/u;
const SUMMARY_LINE_RE = /^([ \t]*<summary>)(.*)(<\/summary>[ \t]*)$/i;

function isWordBoundary(text: string, from: number, to: number): boolean {
  if (from > 0) {
    let prevStart = from - 1;
    if (prevStart > 0) {
      const lo = text.charCodeAt(prevStart);
      const hi = text.charCodeAt(prevStart - 1);
      if (lo >= 0xdc00 && lo <= 0xdfff && hi >= 0xd800 && hi <= 0xdbff) {
        prevStart -= 1;
      }
    }
    if (WORD_CHAR_RE.test(text.slice(prevStart, from))) {
      return false;
    }
  }
  if (to < text.length) {
    const cp = text.codePointAt(to)!;
    const len = cp > 0xffff ? 2 : 1;
    if (WORD_CHAR_RE.test(text.slice(to, to + len))) {
      return false;
    }
  }
  return true;
}

function findExactNfc(
  text: string,
  nfcQuery: string,
  wholeWord: boolean,
): Range[] {
  const qLen = nfcQuery.length;
  if (qLen === 0 || text.length === 0) return [];

  // Fast path when text is already in NFC (zero offset-array allocations)
  if (text === text.normalize("NFC")) {
    const matches: Range[] = [];
    let pos = 0;
    while (pos <= text.length - qLen) {
      const idx = text.indexOf(nfcQuery, pos);
      if (idx === -1) break;
      const end = idx + qLen;
      if (!wholeWord || isWordBoundary(text, idx, end)) {
        matches.push({ from: idx, to: end });
        pos = end;
      } else {
        pos = idx + 1;
      }
    }
    return matches;
  }

  // Slow path: map NFC offsets back to original UTF-16 offsets in `text`
  let normalized = "";
  const origFrom: number[] = [];
  const origTo: number[] = [];

  for (let i = 0; i < text.length; ) {
    const start = i;
    const cp = text.codePointAt(i)!;
    i += cp > 0xffff ? 2 : 1;
    while (i < text.length) {
      const nextCp = text.codePointAt(i)!;
      const nextLen = nextCp > 0xffff ? 2 : 1;
      if (COMBINING_MARK_RE.test(text.slice(i, i + nextLen))) {
        i += nextLen;
      } else {
        break;
      }
    }
    const cluster = text.slice(start, i).normalize("NFC");
    normalized += cluster;
    for (let k = 0; k < cluster.length; k++) {
      origFrom.push(start);
      origTo.push(i);
    }
  }

  const matches: Range[] = [];
  let pos = 0;
  while (pos <= normalized.length - qLen) {
    const idx = normalized.indexOf(nfcQuery, pos);
    if (idx === -1) break;
    const from = origFrom[idx];
    const to = origTo[idx + qLen - 1];
    if (!wholeWord || isWordBoundary(text, from, to)) {
      matches.push({ from, to });
      pos = idx + qLen;
    } else {
      pos = idx + 1;
    }
  }

  return matches;
}

function findFoldedWholeWord(text: string, trimmedQuery: string): Range[] {
  const foldedQuery = foldText(trimmedQuery);
  if (foldedQuery.length === 0 || text.length === 0) return [];
  if (!foldText(text).includes(foldedQuery)) return [];

  let folded = "";
  const foldedFrom: number[] = [];
  const foldedTo: number[] = [];

  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const charLen = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + charLen);
    const f = cp < 0x80
      ? cp >= 65 && cp <= 90
        ? String.fromCharCode(cp + 32)
        : ch
      : foldText(ch);

    if (f.length === 0) {
      if (foldedTo.length > 0) {
        foldedTo[foldedTo.length - 1] = i + charLen;
      }
    } else {
      folded += f;
      for (let k = 0; k < f.length; k++) {
        foldedFrom.push(i);
        foldedTo.push(i + charLen);
      }
    }
    i += charLen;
  }

  const matches: Range[] = [];
  const qLen = foldedQuery.length;
  let pos = 0;
  while (pos <= folded.length - qLen) {
    const idx = folded.indexOf(foldedQuery, pos);
    if (idx === -1) break;
    const from = foldedFrom[idx];
    const to = foldedTo[idx + qLen - 1];
    if (isWordBoundary(text, from, to)) {
      matches.push({ from, to });
      pos = idx + qLen;
    } else {
      pos = idx + 1;
    }
  }
  return matches;
}

/** Matches of the trimmed query, without overlaps. Default: like findMatches (accents and capitals ignored).
 *  matchCase: exact compare after NFC. wholeWord: no letter, digit, combining mark or "_" right before or after. */
export function findInText(
  text: string,
  query: string,
  opts: FindOptions,
): Range[] {
  const trimmed = query.trim();
  if (trimmed.length === 0 || text.length === 0) {
    return [];
  }
  if (opts.matchCase) {
    return findExactNfc(text, trimmed.normalize("NFC"), opts.wholeWord);
  }
  if (!opts.wholeWord) {
    return findMatches(text, trimmed);
  }
  return findFoldedWholeWord(text, trimmed);
}

/** Character ranges of hidden toggle HTML markup (<details>, <summary>, </summary>, </details>) in `doc`. */
export function hiddenToggleMarkupRanges(doc: string): Range[] {
  const toggles = findToggles(doc);
  if (toggles.length === 0) return [];

  const lines = doc.split("\n");
  const lineStarts: number[] = new Array(lines.length);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    lineStarts[i] = offset;
    offset += lines[i].length + 1;
  }

  const hidden: Range[] = [];
  for (const t of toggles) {
    const dIdx = t.detailsLine - 1;
    const sIdx = t.summaryLine - 1;
    const cIdx = t.closeLine - 1;

    if (dIdx >= 0 && dIdx < lines.length) {
      hidden.push({
        from: lineStarts[dIdx],
        to: lineStarts[dIdx] + lines[dIdx].length,
      });
    }

    if (sIdx >= 0 && sIdx < lines.length) {
      const sLine = lines[sIdx];
      const sm = SUMMARY_LINE_RE.exec(sLine);
      if (sm) {
        const sStart = lineStarts[sIdx];
        const openEnd = sStart + sm[1].length;
        const closeStart = openEnd + sm[2].length;
        hidden.push({ from: sStart, to: openEnd });
        hidden.push({ from: closeStart, to: sStart + sLine.length });
      }
    }

    if (cIdx >= 0 && cIdx < lines.length) {
      hidden.push({
        from: lineStarts[cIdx],
        to: lineStarts[cIdx] + lines[cIdx].length,
      });
    }
  }

  return hidden;
}

/** Filter out any matches overlapping hidden toggle markup ranges. */
export function filterVisibleMatches(
  doc: string,
  matches: Range[],
): Range[] {
  if (matches.length === 0) return matches;
  const hidden = hiddenToggleMarkupRanges(doc);
  if (hidden.length === 0) return matches;
  return matches.filter(
    (m) => !hidden.some((h) => m.from < h.to && m.to > h.from),
  );
}

/** Index of the first match starting at or after pos, else 0; -1 when there are none. */
export function matchIndexFrom(matches: Range[], pos: number): number {
  if (matches.length === 0) return -1;
  for (let i = 0; i < matches.length; i++) {
    if (matches[i].from >= pos) {
      return i;
    }
  }
  return 0;
}

/** index + dir with wrapping; -1 when count is 0. */
export function stepIndex(count: number, index: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (index < 0 || index >= count) {
    return dir === 1 ? 0 : count - 1;
  }
  return (index + dir + count) % count;
}

export function replaceOne(
  text: string,
  match: Range,
  replacement: string,
): { doc: string; next: number } {
  const doc =
    text.slice(0, match.from) + replacement + text.slice(match.to);
  const next = match.from + replacement.length;
  return { doc, next };
}

/** The replacement is literal ($1 stays $1). */
export function replaceAll(
  text: string,
  matches: Range[],
  replacement: string,
): { doc: string; count: number } {
  if (matches.length === 0) {
    return { doc: text, count: 0 };
  }
  let out = "";
  let cursor = 0;
  for (const m of matches) {
    out += text.slice(cursor, m.from);
    out += replacement;
    cursor = m.to;
  }
  out += text.slice(cursor);
  return { doc: out, count: matches.length };
}
