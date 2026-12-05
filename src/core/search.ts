import { foldText } from "./fold";
import { splitPath } from "./pages";

export interface Range {
  from: number;
  to: number;
}

export interface Snippet {
  text: string;
  from: number;
  to: number;
  line: number;
}

export interface PageText {
  path: string;
  text: string;
}

export interface SearchResult {
  path: string;
  titleMatch: boolean;
  matchCount: number;
  matches: Range[];
  snippets: Snippet[];
}

const MAX_SNIPPET_CHARS = 80;
const MAX_SNIPPETS_PER_PAGE = 3;

const foldedCharCache = new Map<string, string>();

function foldCodePoint(ch: string, cp: number): string {
  if (cp < 0x80) {
    return cp >= 65 && cp <= 90 ? String.fromCharCode(cp + 32) : ch;
  }
  let cached = foldedCharCache.get(ch);
  if (cached === undefined) {
    cached = foldText(ch);
    if (foldedCharCache.size < 4096) {
      foldedCharCache.set(ch, cached);
    }
  }
  return cached;
}

function findMatchesFolded(text: string, foldedQuery: string): Range[] {
  if (foldedQuery.length === 0 || text.length === 0) {
    return [];
  }

  // Fast pre-check using native whole-string foldText before allocating offset arrays
  if (!foldText(text).includes(foldedQuery)) {
    return [];
  }

  let folded = "";
  const foldedFrom: number[] = [];
  const foldedTo: number[] = [];

  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const charLen = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + charLen);
    const f = foldCodePoint(ch, cp);

    if (f.length === 0) {
      // Combining mark: attach to the previous folded character's end offset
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
    matches.push({
      from: foldedFrom[idx],
      to: foldedTo[idx + qLen - 1],
    });
    pos = idx + qLen;
  }

  return matches;
}

/** Every match of the trimmed query as one phrase, compared with foldText, without overlaps. Blank query: []. */
export function findMatches(text: string, query: string): Range[] {
  const foldedQuery = foldText(query.trim());
  if (foldedQuery === "") {
    return [];
  }
  return findMatchesFolded(text, foldedQuery);
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** The match's line, cut to about 80 characters around the match with "…" where it was cut. */
export function makeSnippet(text: string, match: Range): Snippet {
  const lineStart =
    match.from <= 0 ? 0 : text.lastIndexOf("\n", match.from - 1) + 1;
  const nextNl = text.indexOf("\n", match.from);
  let lineEnd = nextNl === -1 ? text.length : nextNl;
  if (lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 13) {
    lineEnd -= 1;
  }

  let line = 1;
  for (let i = 0; i < lineStart; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }

  const lineText = text.slice(lineStart, lineEnd);
  const relFrom = Math.max(0, match.from - lineStart);
  const relTo = Math.min(lineText.length, Math.max(relFrom, match.to - lineStart));

  if (lineText.length <= MAX_SNIPPET_CHARS) {
    return {
      text: lineText,
      from: relFrom,
      to: relTo,
      line,
    };
  }

  const matchLen = relTo - relFrom;
  const context = Math.max(0, MAX_SNIPPET_CHARS - matchLen);
  const leftContext = Math.floor(context / 2);

  let winStart = Math.max(0, relFrom - leftContext);
  let winEnd = Math.min(lineText.length, winStart + MAX_SNIPPET_CHARS);
  if (winEnd === lineText.length) {
    winStart = Math.max(0, winEnd - MAX_SNIPPET_CHARS);
  }

  if (winStart > 0 && isLowSurrogate(lineText.charCodeAt(winStart))) {
    winStart += 1;
  }
  if (
    winEnd < lineText.length &&
    winEnd > winStart &&
    isHighSurrogate(lineText.charCodeAt(winEnd - 1))
  ) {
    winEnd -= 1;
  }

  const cutLeft = winStart > 0;
  const cutRight = winEnd < lineText.length;
  const slice = lineText.slice(winStart, winEnd);
  const prefix = cutLeft ? "…" : "";
  const suffix = cutRight ? "…" : "";
  const shift = cutLeft ? 1 : 0;

  return {
    text: `${prefix}${slice}${suffix}`,
    from: Math.max(0, relFrom - winStart) + shift,
    to: Math.min(slice.length, Math.max(0, relTo - winStart)) + shift,
    line,
  };
}

/** Pages whose name or text matches: title matches first, then in the order given. Blank query: []. */
export function searchPages(pages: PageText[], query: string): SearchResult[] {
  const foldedQuery = foldText(query.trim());
  if (foldedQuery === "") {
    return [];
  }

  const titleMatches: SearchResult[] = [];
  const bodyMatches: SearchResult[] = [];

  for (const page of pages) {
    const { name } = splitPath(page.path);
    const titleMatch = foldText(name).includes(foldedQuery);
    const matches = findMatchesFolded(page.text, foldedQuery);

    if (!titleMatch && matches.length === 0) {
      continue;
    }

    const snippets = matches
      .slice(0, MAX_SNIPPETS_PER_PAGE)
      .map((m) => makeSnippet(page.text, m));

    const result: SearchResult = {
      path: page.path,
      titleMatch,
      matchCount: matches.length,
      matches,
      snippets,
    };

    if (titleMatch) {
      titleMatches.push(result);
    } else {
      bodyMatches.push(result);
    }
  }

  return [...titleMatches, ...bodyMatches];
}
