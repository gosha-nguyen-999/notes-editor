import { AttachmentError, resolveAssetLink } from "../core/attachments";
import type { TextState } from "./lists";

export interface MarkdownImage {
  from: number;
  to: number;
  lineNumber: number;
  alt: string;
  rawTarget: string;
  repoPath: string | null;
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

function findClosingBracket(
  text: string,
  openBracket: number,
  lineStart: number,
  lineEnd: number,
): number {
  let depth = 1;
  let i = openBracket + 1;
  while (i < lineEnd) {
    const ch = text[i];
    if (ch === "`" && !isEscaped(text, i, lineStart)) {
      let tickEnd = i;
      while (tickEnd < lineEnd && text[tickEnd] === "`") tickEnd++;
      const close = findMatchingBackticks(text, tickEnd, lineEnd, tickEnd - i);
      i = close !== -1 ? close : tickEnd;
      continue;
    }
    if (ch === "[" && !isEscaped(text, i, lineStart)) {
      depth++;
    } else if (ch === "]" && !isEscaped(text, i, lineStart)) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function parseDestination(
  text: string,
  openParen: number,
  lineStart: number,
  lineEnd: number,
): { rawTarget: string; closeParen: number } | null {
  let pos = openParen + 1;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
  }
  if (pos >= lineEnd) return null;

  let rawTarget = "";
  if (text[pos] === ")") {
    return { rawTarget: "", closeParen: pos };
  }

  if (text[pos] === "<") {
    const start = pos + 1;
    let k = start;
    let found = -1;
    while (k < lineEnd) {
      if (text[k] === "<" && !isEscaped(text, k, lineStart)) {
        return null;
      }
      if (text[k] === ">" && !isEscaped(text, k, lineStart)) {
        found = k;
        break;
      }
      k++;
    }
    if (found === -1) return null;
    rawTarget = text.slice(start, found).trim();
    pos = found + 1;
  } else {
    const start = pos;
    let parenDepth = 0;
    while (pos < lineEnd) {
      const ch = text[pos];
      if (ch === " " || ch === "\t") {
        break;
      }
      if (ch === "(" && !isEscaped(text, pos, lineStart)) {
        parenDepth++;
      } else if (ch === ")" && !isEscaped(text, pos, lineStart)) {
        if (parenDepth === 0) {
          break;
        }
        parenDepth--;
      }
      pos++;
    }
    if (parenDepth !== 0 || pos === start) return null;
    rawTarget = text.slice(start, pos).trim();
  }

  let wsCount = 0;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
    wsCount++;
  }

  if (pos < lineEnd && text[pos] === ")") {
    return { rawTarget, closeParen: pos };
  }

  // Optional title: "..." or '...' or (...)
  if (wsCount > 0 && pos < lineEnd) {
    const quote = text[pos];
    if (quote === '"' || quote === "'" || quote === "(") {
      const endChar = quote === "(" ? ")" : quote;
      pos++;
      let foundEnd = false;
      while (pos < lineEnd) {
        if (text[pos] === endChar && !isEscaped(text, pos, lineStart)) {
          pos++;
          foundEnd = true;
          break;
        }
        pos++;
      }
      if (!foundEnd) return null;
      while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
        pos++;
      }
      if (pos < lineEnd && text[pos] === ")") {
        return { rawTarget, closeParen: pos };
      }
    }
  }

  return null;
}

/** All markdown image embeds `![alt](target)` in `text` (sorted by `from`),
 *  skipping fenced code blocks and inline backtick code spans.
 *  Resolves local page assets against `pagePath` via `resolveAssetLink`. */
export function findMarkdownImages(
  text: string,
  pagePath: string,
): MarkdownImage[] {
  const lines = text.split("\n");
  const inFence = computeFencedLines(lines);
  const results: MarkdownImage[] = [];

  let lineStart = 0;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const lineEnd =
      lineStart +
      (rawLine.endsWith("\r") ? rawLine.length - 1 : rawLine.length);

    if (!inFence[lineIdx]) {
      let i = lineStart;
      while (i < lineEnd) {
        const ch = text[i];

        if (ch === "`" && !isEscaped(text, i, lineStart)) {
          let tickEnd = i;
          while (tickEnd < lineEnd && text[tickEnd] === "`") {
            tickEnd++;
          }
          const closeEnd = findMatchingBackticks(
            text,
            tickEnd,
            lineEnd,
            tickEnd - i,
          );
          i = closeEnd !== -1 ? closeEnd : tickEnd;
          continue;
        }

        if (
          ch === "!" &&
          i + 1 < lineEnd &&
          text[i + 1] === "[" &&
          !isEscaped(text, i, lineStart)
        ) {
          // Skip wiki-style ![[...]] embeds
          if (i + 2 < lineEnd && text[i + 2] === "[") {
            i += 3;
            continue;
          }

          const closeBracket = findClosingBracket(
            text,
            i + 1,
            lineStart,
            lineEnd,
          );
          if (
            closeBracket !== -1 &&
            closeBracket + 1 < lineEnd &&
            text[closeBracket + 1] === "("
          ) {
            const parsed = parseDestination(
              text,
              closeBracket + 1,
              lineStart,
              lineEnd,
            );
            if (parsed !== null) {
              const alt = text.slice(i + 2, closeBracket);
              results.push({
                from: i,
                to: parsed.closeParen + 1,
                lineNumber: lineIdx + 1,
                alt,
                rawTarget: parsed.rawTarget,
                repoPath: resolveAssetLink(pagePath, parsed.rawTarget),
              });
              i = parsed.closeParen + 1;
              continue;
            }
          }
        }

        i++;
      }
    }

    lineStart += rawLine.length + 1;
  }

  return results;
}

/** Inserts one or more markdown image embeds at `s.from..s.to`, placing them cleanly on their own lines:
 *  adds a leading "\n" if text precedes `s.from` on the same line, joins `embeds` with "\n",
 *  and adds a trailing "\n" if text follows `s.to` on the same line.
 *  Cursor lands right after the last inserted embed. Returns `s` unchanged when `embeds` is empty. */
export function insertImageMarkdown(
  s: TextState,
  embeds: readonly string[],
): TextState {
  if (embeds.length === 0) return s;

  const before = s.doc.slice(0, s.from);
  const after = s.doc.slice(s.to);
  const needLeading = before.length > 0 && !before.endsWith("\n");
  const needTrailing = after.length > 0 && !after.startsWith("\n");
  const body = embeds.join("\n");
  const inserted = `${needLeading ? "\n" : ""}${body}${needTrailing ? "\n" : ""}`;
  const cursor = before.length + (needLeading ? 1 : 0) + body.length;

  return {
    doc: before + inserted + after,
    from: cursor,
    to: cursor,
  };
}

/** Inserts one or more markdown image embeds as a block on their own line(s) and places the cursor
 *  on the line immediately below the last embed (reusing an existing trailing newline if present).
 *  Returns `s` unchanged when `embeds` is empty. */
export function insertImageBlock(
  s: TextState,
  embeds: readonly string[],
): TextState {
  if (embeds.length === 0) return s;

  const before = s.doc.slice(0, s.from);
  const after = s.doc.slice(s.to);
  const needLeading = before.length > 0 && !before.endsWith("\n");
  const hasFollowingNl = after.startsWith("\n");
  const body = embeds.join("\n");
  const inserted = `${needLeading ? "\n" : ""}${body}${hasFollowingNl ? "" : "\n"}`;
  const cursor = before.length + (needLeading ? 1 : 0) + body.length + 1;

  return {
    doc: before + inserted + after,
    from: cursor,
    to: cursor,
  };
}

/** User-facing message for an error while adding an image. */
export function formatAttachmentError(err: unknown): string {
  if (err instanceof AttachmentError) {
    switch (err.code) {
      case "too-large":
        return "Image is too large (max 10 MB).";
      case "empty":
        return "Image file is empty.";
      case "unsupported-type":
        return "Unsupported image format.";
      default:
        return "Couldn't add image.";
    }
  }
  return "Couldn't add image.";
}

/** Clean fallback label for Copy as formatted text:
 *  `[Image: ${alt}]` when trimmed `alt` is non-empty;
 *  otherwise `[Image: ${decodedFileName}]` from the last path segment of `rawTarget`;
 *  otherwise `[Image]`. */
export function imageFormattedFallback(alt: string, rawTarget: string): string {
  const trimmedAlt = alt.trim();
  if (trimmedAlt.length > 0) {
    return `[Image: ${trimmedAlt}]`;
  }

  let target = rawTarget.trim();
  if (target.startsWith("<") && target.endsWith(">")) {
    target = target.slice(1, -1).trim();
  }
  const queryOrHash = target.search(/[?#]/);
  if (queryOrHash !== -1) {
    target = target.slice(0, queryOrHash);
  }
  const slash = Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\"));
  const lastSeg = (slash === -1 ? target : target.slice(slash + 1)).trim();
  if (lastSeg.length > 0) {
    let decoded = lastSeg;
    try {
      decoded = decodeURIComponent(lastSeg).trim();
    } catch {
      decoded = lastSeg;
    }
    if (decoded.length > 0) {
      return `[Image: ${decoded}]`;
    }
  }

  return "[Image]";
}
