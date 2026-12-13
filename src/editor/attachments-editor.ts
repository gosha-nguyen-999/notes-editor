import {
  AttachmentError,
  formatAssetLinkTarget,
  formatImageMarkdown,
  isImageFileName,
  resolveAssetLink,
} from "../core/attachments";
import { insertImageMarkdown } from "./images-editor";
import type { TextState } from "./lists";

export interface MarkdownAttachment {
  from: number;
  to: number;
  lineNumber: number;
  label: string;
  rawTarget: string;
  repoPath: string;
  fileName: string;
}

export const BLOCKED_ATTACHMENT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".com",
  ".msi",
  ".ps1",
  ".vbs",
  ".vbe",
  ".js",
  ".jse",
  ".wsf",
  ".wsh",
  ".scr",
  ".pif",
  ".lnk",
  ".hta",
  ".reg",
  ".sh",
  ".apk",
]);

export function isBlockedAttachmentFile(fileName: string): boolean {
  const slash = Math.max(fileName.lastIndexOf("/"), fileName.lastIndexOf("\\"));
  const base = slash === -1 ? fileName : fileName.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return false;
  return BLOCKED_ATTACHMENT_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

export function formatAttachmentMarkdown(
  pagePath: string,
  fileName: string,
  label = fileName,
): string {
  const cleaned = label
    .replace(/[\r\n[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const safeLabel = cleaned.length > 0 ? cleaned : fileName;
  return `[${safeLabel}](${formatAssetLinkTarget(pagePath, fileName)})`;
}

export function formatAssetEmbed(pagePath: string, fileName: string): string {
  if (isImageFileName(fileName)) {
    return formatImageMarkdown(pagePath, fileName);
  }
  return formatAttachmentMarkdown(pagePath, fileName);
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
  if (pos >= lineEnd || text[pos] === ")") return null;

  let rawTarget = "";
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

export function findMarkdownAttachments(
  text: string,
  pagePath: string,
): MarkdownAttachment[] {
  const lines = text.split("\n");
  const inFence = computeFencedLines(lines);
  const results: MarkdownAttachment[] = [];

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

        if (ch === "[" && !isEscaped(text, i, lineStart)) {
          // Skip ![...](...) image embeds
          if (
            i > lineStart &&
            text[i - 1] === "!" &&
            !isEscaped(text, i - 1, lineStart)
          ) {
            i++;
            continue;
          }
          // Skip [[...]] wiki page links
          if (i + 1 < lineEnd && text[i + 1] === "[") {
            i += 2;
            continue;
          }

          const closeBracket = findClosingBracket(text, i, lineStart, lineEnd);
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
              const repoPath = resolveAssetLink(pagePath, parsed.rawTarget);
              if (repoPath !== null) {
                const slash = repoPath.lastIndexOf("/");
                const fileName =
                  slash === -1 ? repoPath : repoPath.slice(slash + 1);
                results.push({
                  from: i,
                  to: parsed.closeParen + 1,
                  lineNumber: lineIdx + 1,
                  label: text.slice(i + 1, closeBracket),
                  rawTarget: parsed.rawTarget,
                  repoPath,
                  fileName,
                });
                i = parsed.closeParen + 1;
                continue;
              }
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

export function insertAttachmentMarkdown(
  s: TextState,
  embeds: readonly string[],
): TextState {
  return insertImageMarkdown(s, embeds);
}

export function formatFileAttachmentError(err: unknown): string {
  if (err instanceof AttachmentError) {
    switch (err.code) {
      case "too-large":
        return "File is too large (max 10 MB).";
      case "empty":
        return "File is empty.";
      default:
        return "Couldn't attach file.";
    }
  }
  return "Couldn't attach file.";
}
