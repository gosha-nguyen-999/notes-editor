import { formatDate } from "./format";
import { parseListItem, type TextState } from "./lists";
import { createStarterTable } from "./tables";

export type BlockType =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "number"
  | "check"
  | "quote";

export type SlashCommandId =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "todo"
  | "bullet"
  | "number"
  | "toggle"
  | "quote"
  | "code"
  | "divider"
  | "table"
  | "page-link"
  | "image"
  | "file"
  | "date";

export interface SlashCommand {
  id: SlashCommandId;
  label: string;
  description: string;
  keywords: readonly string[];
  shortcut?: string;
}

export interface SlashTrigger {
  from: number;
  to: number;
  query: string;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: "text",
    label: "Text",
    description: "Plain paragraph text",
    keywords: ["paragraph", "plain", "normal", "p"],
  },
  {
    id: "h1",
    label: "Heading 1",
    description: "Large section heading",
    keywords: ["heading", "title", "h1", "#"],
    shortcut: "#",
  },
  {
    id: "h2",
    label: "Heading 2",
    description: "Medium section heading",
    keywords: ["heading", "subtitle", "h2", "##"],
    shortcut: "##",
  },
  {
    id: "h3",
    label: "Heading 3",
    description: "Small section heading",
    keywords: ["heading", "h3", "###"],
    shortcut: "###",
  },
  {
    id: "todo",
    label: "To-do list",
    description: "Track tasks with checkboxes",
    keywords: ["checkbox", "task", "check", "to-do", "checklist"],
    shortcut: "[]",
  },
  {
    id: "bullet",
    label: "Bullet list",
    description: "Simple bulleted list",
    keywords: ["list", "ul", "unordered", "dash"],
    shortcut: "-",
  },
  {
    id: "number",
    label: "Numbered list",
    description: "List with numbering",
    keywords: ["ordered", "ol", "list", "1."],
    shortcut: "1.",
  },
  {
    id: "toggle",
    label: "Toggle block",
    description: "Collapsible dropdown section",
    keywords: ["dropdown", "collapsible", "details", "summary", "accordion"],
  },
  {
    id: "quote",
    label: "Quote",
    description: "Capture a quote or callout",
    keywords: ["blockquote", "callout", "q"],
    shortcut: ">",
  },
  {
    id: "code",
    label: "Code block",
    description: "Fenced code snippet",
    keywords: ["snippet", "pre", "fence", "```"],
    shortcut: "```",
  },
  {
    id: "divider",
    label: "Divider",
    description: "Horizontal dividing line",
    keywords: ["hr", "line", "rule", "separator", "div", "---"],
    shortcut: "---",
  },
  {
    id: "table",
    label: "Table",
    description: "Insert an editable Markdown table",
    keywords: ["grid", "columns", "rows", "spreadsheet", "tab"],
  },
  {
    id: "page-link",
    label: "Link to page",
    description: "Insert a [[page]] link",
    keywords: ["page", "link", "wiki", "internal", "[["],
    shortcut: "[[",
  },
  {
    id: "image",
    label: "Image",
    description: "Insert an image from disk",
    keywords: ["img", "photo", "picture", "media"],
  },
  {
    id: "file",
    label: "File attachment",
    description: "Attach a file to this page",
    keywords: ["attach", "attachment", "pdf", "document"],
  },
  {
    id: "date",
    label: "Today's date",
    description: "Insert today's YYYY-MM-DD date",
    keywords: ["today", "now", "calendar", "day"],
  },
];

const MAX_SLASH_QUERY_LEN = 24;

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

function adjustCol(
  col: number,
  oldPrefixLen: number,
  newPrefixLen: number,
): number {
  if (col >= oldPrefixLen) return col + (newPrefixLen - oldPrefixLen);
  return Math.min(col, newPrefixLen);
}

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
      while (end < lineEnd && text[end] === "`") end++;
      if (end - i === tickCount) return end;
      i = end;
    } else {
      i++;
    }
  }
  return -1;
}

function isInsideInlineCode(
  doc: string,
  lineStart: number,
  lineEnd: number,
  cursor: number,
): boolean {
  let i = lineStart;
  while (i < lineEnd) {
    if (doc[i] === "`" && !isEscaped(doc, i, lineStart)) {
      let tickEnd = i;
      while (tickEnd < lineEnd && doc[tickEnd] === "`") tickEnd++;
      const closeEnd = findMatchingBackticks(doc, tickEnd, lineEnd, tickEnd - i);
      if (closeEnd !== -1) {
        if (cursor > i && cursor < closeEnd) return true;
        i = closeEnd;
        continue;
      }
      i = tickEnd;
      continue;
    }
    i++;
  }
  return false;
}

/** Active `/query` slash-menu trigger right before `cursor`, or null.
 *  Skips fenced code blocks, inline backtick spans, mid-word slashes, URLs, and spaces. */
export function slashMenuTrigger(
  doc: string,
  cursor: number,
): SlashTrigger | null {
  if (cursor < 1 || cursor > doc.length) return null;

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

  if (targetLineIdx === -1 || inFence[targetLineIdx] || cursor > lineEnd) {
    return null;
  }

  if (isInsideInlineCode(doc, lineStart, lineEnd, cursor)) {
    return null;
  }

  for (let p = cursor - 1; p >= lineStart; p--) {
    const ch = doc[p];
    if (ch === " " || ch === "\t") {
      return null;
    }
    if (ch === "/") {
      const queryLen = cursor - (p + 1);
      if (queryLen > MAX_SLASH_QUERY_LEN) return null;
      if (p > lineStart && doc[p - 1] !== " " && doc[p - 1] !== "\t") {
        return null;
      }
      return {
        from: p,
        to: cursor,
        query: doc.slice(p + 1, cursor),
      };
    }
    if (cursor - p > MAX_SLASH_QUERY_LEN + 1) {
      return null;
    }
  }

  return null;
}

/** Filters `SLASH_COMMANDS` by `query` (case-insensitive), ranking prefix matches on id/label/keywords ahead of substring matches. */
export function filterSlashCommands(query: string): SlashCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SLASH_COMMANDS];

  const prefixMatches: SlashCommand[] = [];
  const subMatches: SlashCommand[] = [];

  for (const cmd of SLASH_COMMANDS) {
    const id = cmd.id.toLowerCase();
    const label = cmd.label.toLowerCase();
    const desc = cmd.description.toLowerCase();
    const keywords = cmd.keywords.map((k) => k.toLowerCase());

    if (
      id.startsWith(q) ||
      label.startsWith(q) ||
      keywords.some((k) => k.startsWith(q))
    ) {
      prefixMatches.push(cmd);
    } else if (
      id.includes(q) ||
      label.includes(q) ||
      desc.includes(q) ||
      keywords.some((k) => k.includes(q))
    ) {
      subMatches.push(cmd);
    }
  }

  return [...prefixMatches, ...subMatches];
}

/** Wraps/unwraps a single-line selection with `` ` ``. Returns null for multi-line selections. */
export function toggleInlineCode(s: TextState): TextState | null {
  if (s.from === s.to) {
    const doc = s.doc.slice(0, s.from) + "``" + s.doc.slice(s.from);
    return { doc, from: s.from + 1, to: s.from + 1 };
  }

  const rawSelected = s.doc.slice(s.from, s.to);
  if (rawSelected.includes("\n")) return null;

  let innerFrom = s.from;
  let innerTo = s.to;
  while (innerFrom < innerTo && s.doc[innerFrom] === " ") innerFrom++;
  while (innerTo > innerFrom && s.doc[innerTo - 1] === " ") innerTo--;

  if (innerFrom === innerTo) {
    const doc = s.doc.slice(0, innerFrom) + "``" + s.doc.slice(innerFrom);
    return { doc, from: innerFrom + 1, to: innerFrom + 1 };
  }

  const innerText = s.doc.slice(innerFrom, innerTo);

  const wrappedOutside =
    innerFrom >= 1 &&
    s.doc[innerFrom - 1] === "`" &&
    s.doc[innerTo] === "`";
  if (wrappedOutside) {
    const doc =
      s.doc.slice(0, innerFrom - 1) + innerText + s.doc.slice(innerTo + 1);
    return { doc, from: innerFrom - 1, to: innerTo - 1 };
  }

  const wrappedInside =
    innerText.length >= 2 &&
    innerText.startsWith("`") &&
    innerText.endsWith("`");
  if (wrappedInside) {
    const unwrapped = innerText.slice(1, -1);
    const doc = s.doc.slice(0, innerFrom) + unwrapped + s.doc.slice(innerTo);
    return { doc, from: innerFrom, to: innerTo - 2 };
  }

  const doc =
    s.doc.slice(0, innerFrom) + "`" + innerText + "`" + s.doc.slice(innerTo);
  return { doc, from: innerFrom + 1, to: innerTo + 1 };
}

/** Toggles `> ` blockquote prefix across selected non-blank lines (or the current line if blank). */
export function toggleBlockquote(s: TextState): TextState {
  const { lines, starts } = splitDoc(s.doc);
  const { firstLine, lastLine, fromLC, toLC } = selectedLineRange(
    lines,
    starts,
    s.from,
    s.to,
  );
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];

  const targetLines: number[] = [];
  for (let i = firstLine; i <= lastLine; i++) {
    if (lines[i].trim().length > 0) targetLines.push(i);
  }
  if (targetLines.length === 0) {
    targetLines.push(firstLine);
  }

  const allQuoted = targetLines.every((i) => /^> ?/.test(lines[i]));

  if (allQuoted) {
    for (const i of targetLines) {
      const m = /^> ?/.exec(lines[i]);
      if (!m) continue;
      const oldLen = m[0].length;
      lines[i] = lines[i].slice(oldLen);
      for (const lc of tracked) {
        if (lc.line === i) {
          lc.col = adjustCol(lc.col, oldLen, 0);
        }
      }
    }
  } else {
    for (const i of targetLines) {
      if (/^> /.test(lines[i])) continue;
      if (lines[i].startsWith(">")) {
        lines[i] = "> " + lines[i].slice(1);
        for (const lc of tracked) {
          if (lc.line === i) {
            lc.col = adjustCol(lc.col, 1, 2);
          }
        }
      } else {
        lines[i] = "> " + lines[i];
        for (const lc of tracked) {
          if (lc.line === i) {
            lc.col = adjustCol(lc.col, 0, 2);
          }
        }
      }
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

/** Detects the block type of the line at `s.from`. */
export function currentBlockType(s: TextState): BlockType {
  const { lines, starts } = splitDoc(s.doc);
  const { line } = offsetToLineCol(starts, Math.max(0, Math.min(s.from, s.doc.length)));
  const text = lines[line] ?? "";

  const item = parseListItem(text);
  if (item) {
    if (item.checkbox !== null) return "check";
    if (item.number !== null) return "number";
    return "bullet";
  }

  const hm = /^(#{1,3}) /.exec(text);
  if (hm) {
    if (hm[1].length === 1) return "h1";
    if (hm[1].length === 2) return "h2";
    return "h3";
  }

  if (/^>\s?/.test(text)) return "quote";

  return "text";
}

/** Converts every selected line (including empty lines) into `type`.
 *  Preserves leading indentation for list types (`bullet`, `number`, `check`),
 *  and strips leading indentation for `text`, `h1`, `h2`, `h3`, and `quote`. */
export function setBlockType(s: TextState, type: BlockType): TextState {
  const { lines, starts } = splitDoc(s.doc);
  const { firstLine, lastLine, fromLC, toLC } = selectedLineRange(
    lines,
    starts,
    s.from,
    s.to,
  );
  const tracked: LineCol[] = s.from === s.to ? [fromLC] : [fromLC, toLC];
  const counters = new Map<number, number>();

  for (let i = firstLine; i <= lastLine; i++) {
    const line = lines[i];
    const item = parseListItem(line);

    let indentStr = "";
    let oldPrefixLen = 0;
    let existingBox: string | null = null;

    if (item !== null) {
      indentStr = line.slice(0, item.indent);
      oldPrefixLen = item.contentStart;
      existingBox = item.checkbox;
    } else {
      const qm = /^([ \t]*)>[ \t]?/.exec(line);
      if (qm) {
        indentStr = qm[1];
        oldPrefixLen = qm[0].length;
      } else {
        const hm = /^([ \t]*)(#{1,6})(?: +|$)/.exec(line);
        if (hm) {
          indentStr = hm[1];
          oldPrefixLen = hm[0].length;
        } else {
          const im = /^([ \t]*)/.exec(line)!;
          indentStr = im[1];
          oldPrefixLen = indentStr.length;
        }
      }
    }

    let newPrefix: string;
    switch (type) {
      case "text":
        newPrefix = "";
        break;
      case "h1":
        newPrefix = "# ";
        break;
      case "h2":
        newPrefix = "## ";
        break;
      case "h3":
        newPrefix = "### ";
        break;
      case "quote":
        newPrefix = "> ";
        break;
      case "bullet":
        newPrefix = `${indentStr}- `;
        break;
      case "check":
        newPrefix = `${indentStr}- ${existingBox ?? "[ ]"} `;
        break;
      case "number": {
        const indentLen = indentStr.length;
        for (const key of counters.keys()) {
          if (key > indentLen) counters.delete(key);
        }
        const nextNum = (counters.get(indentLen) ?? 0) + 1;
        counters.set(indentLen, nextNum);
        newPrefix = `${indentStr}${nextNum}. `;
        break;
      }
    }

    lines[i] = newPrefix + line.slice(oldPrefixLen);
    for (const lc of tracked) {
      if (lc.line === i) {
        lc.col = adjustCol(lc.col, oldPrefixLen, newPrefix.length);
      }
    }
  }

  const doc = lines.join("\n");
  const from = lineColToOffset(lines, fromLC);
  const to = s.from === s.to ? from : lineColToOffset(lines, toLC);
  return { doc, from, to };
}

/** Strips the `/query` trigger slice and applies the chosen slash command. */
export function applySlashCommand(
  s: TextState,
  trigger: SlashTrigger,
  commandId: SlashCommandId,
  now: Date = new Date(),
): TextState {
  const baseDoc = s.doc.slice(0, trigger.from) + s.doc.slice(trigger.to);
  const baseState: TextState = {
    doc: baseDoc,
    from: trigger.from,
    to: trigger.from,
  };

  switch (commandId) {
    case "text":
    case "h1":
    case "h2":
    case "h3":
    case "bullet":
    case "number":
    case "quote":
      return setBlockType(baseState, commandId);

    case "todo":
      return setBlockType(baseState, "check");

    case "toggle": {
      const insert = "<details>\n<summary></summary>\n\n\n</details>";
      const doc =
        baseDoc.slice(0, trigger.from) + insert + baseDoc.slice(trigger.from);
      const cursor = trigger.from + "<details>\n<summary>".length;
      return { doc, from: cursor, to: cursor };
    }

    case "code": {
      const insert = "```\n\n```";
      const doc =
        baseDoc.slice(0, trigger.from) + insert + baseDoc.slice(trigger.from);
      const cursor = trigger.from + 4;
      return { doc, from: cursor, to: cursor };
    }

    case "divider": {
      const insert = "---\n";
      const doc =
        baseDoc.slice(0, trigger.from) + insert + baseDoc.slice(trigger.from);
      const cursor = trigger.from + insert.length;
      return { doc, from: cursor, to: cursor };
    }

    case "table": {
      const before = baseDoc.slice(0, trigger.from);
      const after = baseDoc.slice(trigger.from);
      const needLeading = before.length > 0 && !before.endsWith("\n");
      const hasFollowingNl = after.startsWith("\n");
      const body = createStarterTable();
      const inserted = `${needLeading ? "\n" : ""}${body}${hasFollowingNl ? "" : "\n"}`;
      const cursor = before.length + (needLeading ? 1 : 0) + body.length + 1;
      return {
        doc: before + inserted + after,
        from: cursor,
        to: cursor,
      };
    }

    case "page-link": {
      const insert = "[[";
      const doc =
        baseDoc.slice(0, trigger.from) + insert + baseDoc.slice(trigger.from);
      const cursor = trigger.from + insert.length;
      return { doc, from: cursor, to: cursor };
    }

    case "date": {
      const insert = formatDate(now);
      const doc =
        baseDoc.slice(0, trigger.from) + insert + baseDoc.slice(trigger.from);
      const cursor = trigger.from + insert.length;
      return { doc, from: cursor, to: cursor };
    }

    case "image":
    case "file":
      return baseState;
  }
}
