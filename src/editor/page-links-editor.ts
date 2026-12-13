import { foldText, matchesQuery } from "../core/fold";
import {
  formatPageLink,
  unwrapPageLink,
  type PageLink,
} from "../core/page-links";
import { splitPath, type TreeNode } from "../core/pages";
import type { TextState } from "./lists";

export interface PageLinkTrigger {
  from: number;
  to: number;
  query: string;
}

export interface PagePickerItem {
  path: string;
  name: string;
  parentLabel: string;
}

const DEFAULT_PICKER_LIMIT = 20;

function computeFencedLines(lines: string[]): boolean[] {
  const inFence: boolean[] = new Array(lines.length).fill(false);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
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

function isEscaped(text: string, index: number, lineStart: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= lineStart && text[pos] === "\\") {
    backslashes++;
    pos--;
  }
  return backslashes % 2 === 1;
}

function findMatchingBackticks(
  text: string,
  from: number,
  lineEnd: number,
  tickCount: number,
): number {
  let i = from;
  while (i < lineEnd) {
    if (text[i] === "`") {
      let end = i;
      while (end < lineEnd && text[end] === "`") {
        end++;
      }
      if (end - i === tickCount) {
        return end;
      }
      i = end;
    } else {
      i++;
    }
  }
  return -1;
}

/** The PageLink covering `pos` (edges included), or null. */
export function pageLinkAt(links: PageLink[], pos: number): PageLink | null {
  for (const link of links) {
    if (pos >= link.from && pos <= link.to) {
      return link;
    }
  }
  return null;
}

/** Matches `target` against `tree` (NFC, segment-by-segment case-insensitively).
 *  Returns the canonical existing page path (e.g. "Work/Week 2"), or null if missing. */
export function resolvePageTarget(
  tree: TreeNode[],
  target: string,
): string | null {
  const norm = target.normalize("NFC").trim();
  if (norm.length === 0) {
    return null;
  }

  const segments = norm.split("/").map((seg) => seg.trim());
  if (segments.some((seg) => seg.length === 0)) {
    return null;
  }

  let level = tree;
  let matched: TreeNode | null = null;
  for (const seg of segments) {
    const segLower = seg.toLowerCase();
    const found =
      level.find((node) => node.name.normalize("NFC").toLowerCase() === segLower) ??
      null;
    if (!found) {
      return null;
    }
    matched = found;
    level = found.children;
  }

  return matched ? matched.path : null;
}

/** Active `[[query` autocomplete trigger right before `cursor`, or null.
 *  Returns null inside fenced code or inline backtick spans, for `\[[` escapes or `![[` embeds,
 *  or if `[`, `]`, `|` or a newline appears between `[[` and `cursor`. */
export function pageLinkTrigger(
  doc: string,
  cursor: number,
): PageLinkTrigger | null {
  if (cursor < 2 || cursor > doc.length) {
    return null;
  }

  const lines = doc.split("\n");
  const inFence = computeFencedLines(lines);

  let lineStart = 0;
  let targetLineIdx = -1;
  let lineEnd = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const cleanLen = rawLine.endsWith("\r") ? rawLine.length - 1 : rawLine.length;
    const end = lineStart + cleanLen;
    if (cursor >= lineStart && cursor <= lineStart + rawLine.length) {
      targetLineIdx = idx;
      lineEnd = end;
      break;
    }
    lineStart += rawLine.length + 1;
  }

  if (targetLineIdx === -1 || inFence[targetLineIdx]) {
    return null;
  }

  if (cursor > lineEnd) {
    return null;
  }

  // Scan the line for inline backtick code spans and unescaped non-embed `[[` before `cursor`.
  let activeFrom = -1;
  let i = lineStart;
  while (i < lineEnd) {
    const ch = doc[i];
    if (ch === "`" && !isEscaped(doc, i, lineStart)) {
      let tickEnd = i;
      while (tickEnd < lineEnd && doc[tickEnd] === "`") {
        tickEnd++;
      }
      const closeEnd = findMatchingBackticks(
        doc,
        tickEnd,
        lineEnd,
        tickEnd - i,
      );
      if (closeEnd !== -1) {
        // Cursor strictly inside an inline backtick code span
        if (cursor > i && cursor < closeEnd) {
          return null;
        }
        // Code span opened after an earlier `[[` before cursor is still fine to continue scanning,
        // wait: if `i < cursor` and `closeEnd >= cursor`, cursor is inside/at end of span.
        if (i < cursor && closeEnd > cursor) {
          return null;
        }
        i = closeEnd;
        continue;
      }
      i = tickEnd;
      continue;
    }

    if (
      i + 2 <= cursor &&
      ch === "[" &&
      i + 1 < lineEnd &&
      doc[i + 1] === "["
    ) {
      const escaped = isEscaped(doc, i, lineStart);
      const isEmbed =
        i > lineStart &&
        doc[i - 1] === "!" &&
        !isEscaped(doc, i - 1, lineStart);
      if (!escaped && !isEmbed) {
        const between = doc.slice(i + 2, cursor);
        if (
          !between.includes("[") &&
          !between.includes("]") &&
          !between.includes("|") &&
          !between.includes("\n") &&
          !between.includes("\r")
        ) {
          activeFrom = i;
        }
      }
    }

    i++;
  }

  if (activeFrom === -1) {
    return null;
  }

  return {
    from: activeFrom,
    to: cursor,
    query: doc.slice(activeFrom + 2, cursor),
  };
}

/** Pages matching `query` (accent-insensitive via foldText / matchesQuery), excluding `current` if given.
 *  Blank query: recent existing pages first, then remaining pages in tree order.
 *  Non-blank query: same 3-group ranking as switcherResults (name starts with query, name contains all words,
 *  full label contains all words; within each group: recent first, then tree order). At most `limit` (default 20). */
export function pagePickerResults(
  tree: TreeNode[],
  query: string,
  recent: string[] = [],
  current: string | null = null,
  limit: number = DEFAULT_PICKER_LIMIT,
): PagePickerItem[] {
  if (limit <= 0) {
    return [];
  }

  const all: { item: PagePickerItem; treeIndex: number }[] = [];
  const byPath = new Map<string, PagePickerItem>();

  const walk = (nodes: TreeNode[]): void => {
    for (const node of nodes) {
      const { parent, name } = splitPath(node.path);
      const parentLabel = parent === "" ? "" : parent.split("/").join(" › ");
      const item: PagePickerItem = { path: node.path, name, parentLabel };
      all.push({ item, treeIndex: all.length });
      byPath.set(node.path, item);
      if (node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(tree);

  const trimmedQuery = query.trim();
  if (trimmedQuery === "") {
    const out: PagePickerItem[] = [];
    const seen = new Set<string>();

    for (const path of recent) {
      if (out.length >= limit) break;
      if (path === current || seen.has(path)) continue;
      const item = byPath.get(path);
      if (!item) continue;
      seen.add(path);
      out.push(item);
    }

    for (const { item } of all) {
      if (out.length >= limit) break;
      if (item.path === current || seen.has(item.path)) continue;
      seen.add(item.path);
      out.push(item);
    }

    return out;
  }

  const recentRank = new Map<string, number>();
  for (const path of recent) {
    if (!recentRank.has(path)) {
      recentRank.set(path, recentRank.size);
    }
  }

  const foldedQuery = foldText(trimmedQuery);
  const scored: {
    item: PagePickerItem;
    group: 0 | 1 | 2;
    rank: number;
    treeIndex: number;
  }[] = [];

  for (const { item, treeIndex } of all) {
    if (item.path === current) continue;

    const fullLabel =
      item.parentLabel === ""
        ? item.name
        : `${item.parentLabel} › ${item.name}`;
    if (
      !matchesQuery(fullLabel, trimmedQuery) &&
      !matchesQuery(item.path, trimmedQuery)
    ) {
      continue;
    }

    const foldedName = foldText(item.name);
    let group: 0 | 1 | 2;
    if (foldedName.startsWith(foldedQuery)) {
      group = 0;
    } else if (matchesQuery(item.name, trimmedQuery)) {
      group = 1;
    } else {
      group = 2;
    }

    scored.push({
      item,
      group,
      rank: recentRank.get(item.path) ?? Number.POSITIVE_INFINITY,
      treeIndex,
    });
  }

  scored.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.treeIndex - b.treeIndex;
  });

  return scored.slice(0, limit).map((s) => s.item);
}

/** Replaces `trigger.from..trigger.to` (also consuming an immediate `]]` right after `trigger.to` if present)
 *  with `[[targetPath]]`, putting the cursor right after `]]`. */
export function applyPageLinkPick(
  s: TextState,
  trigger: PageLinkTrigger,
  targetPath: string,
): TextState {
  const replaceTo =
    s.doc.slice(trigger.to, trigger.to + 2) === "]]"
      ? trigger.to + 2
      : trigger.to;
  const formatted = formatPageLink(targetPath);
  const doc = s.doc.slice(0, trigger.from) + formatted + s.doc.slice(replaceTo);
  const cursor = trigger.from + formatted.length;
  return { doc, from: cursor, to: cursor };
}

/** Replaces `existing` with `formatPageLink(target, label)`, cursor right after `]]`. */
export function applyPageLinkEdit(
  s: TextState,
  existing: PageLink,
  target: string,
  label: string | null,
): TextState {
  const formatted = formatPageLink(target, label);
  const doc = s.doc.slice(0, existing.from) + formatted + s.doc.slice(existing.to);
  const cursor = existing.from + formatted.length;
  return { doc, from: cursor, to: cursor };
}

/** Replaces `existing` with `unwrapPageLink(existing)`, cursor at the end of the unwrapped text. */
export function removePageLink(s: TextState, existing: PageLink): TextState {
  const unwrapped = unwrapPageLink(existing);
  const doc = s.doc.slice(0, existing.from) + unwrapped + s.doc.slice(existing.to);
  const cursor = existing.from + unwrapped.length;
  return { doc, from: cursor, to: cursor };
}
