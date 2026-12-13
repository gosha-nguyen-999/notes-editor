import type { FileSystem } from "./fs";

export const ASSETS_DIR = ".assets";
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".avif",
]);

const MIME_TO_IMAGE_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/avif": ".avif",
};

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
};

const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const FORBIDDEN_FILE_CHARS_RE = /[\\/:*?"<>|\x00-\x1f]/g;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

const utf8Encoder = new TextEncoder();

export type AttachmentErrorCode =
  | "too-large"
  | "empty"
  | "unsupported-type"
  | "invalid-name";

export class AttachmentError extends Error {
  readonly code: AttachmentErrorCode;
  readonly maxBytes?: number;

  constructor(code: AttachmentErrorCode, message: string, maxBytes?: number) {
    super(message);
    this.name = "AttachmentError";
    this.code = code;
    if (maxBytes !== undefined) {
      this.maxBytes = maxBytes;
    }
  }
}

export interface SavePageAssetOptions {
  fs: FileSystem;
  pagePath: string;
  bytes: Uint8Array;
  fileName?: string;
  mimeType?: string;
  imagesOnly?: boolean;
  now?: () => Date;
}

export interface SavedPageAsset {
  fileName: string;
  repoPath: string;
  markdownTarget: string;
}

function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).byteLength;
}

function trimToUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (utf8ByteLength(text) <= maxBytes) return text;
  let out = "";
  let used = 0;
  for (const ch of text) {
    const chBytes = utf8ByteLength(ch);
    if (used + chBytes > maxBytes) break;
    out += ch;
    used += chBytes;
  }
  return out;
}

function splitFileName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    return { stem: name.slice(0, dot), ext: name.slice(dot) };
  }
  return { stem: name, ext: "" };
}

function isSafeRelativePath(path: string): boolean {
  if (
    !path ||
    path.startsWith("/") ||
    path.endsWith("/") ||
    path.includes("\\") ||
    path.includes("\0")
  ) {
    return false;
  }
  const parts = path.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") {
      return false;
    }
  }
  return true;
}

function encodeSegment(seg: string): string {
  return encodeURIComponent(seg.normalize("NFC"))
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
}

function sanitizeStem(raw: string): string {
  return raw
    .replace(FORBIDDEN_FILE_CHARS_RE, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");
}

export function isImageFileName(name: string): boolean {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  const base = slash === -1 ? name : name.slice(slash + 1);
  const { ext } = splitFileName(base);
  if (!ext) return false;
  return IMAGE_EXTENSIONS.has(ext.toLowerCase());
}

export function imageExtensionForMime(mime: string): string | null {
  const base = mime.split(";")[0].trim().toLowerCase();
  return MIME_TO_IMAGE_EXT[base] ?? null;
}

export function mimeForFileName(name: string): string {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  const base = slash === -1 ? name : name.slice(slash + 1);
  const { ext } = splitFileName(base);
  if (!ext) return "application/octet-stream";
  return EXT_TO_MIME[ext.toLowerCase()] ?? "application/octet-stream";
}

export function pageAssetsDir(pagePath: string): string {
  if (!pagePath || !isSafeRelativePath(pagePath)) {
    throw new AttachmentError("invalid-name", "Page path is empty or invalid.");
  }
  return `${pagePath}/${ASSETS_DIR}`;
}

export function isPageAssetPath(repoPath: string): boolean {
  if (!isSafeRelativePath(repoPath)) return false;
  const parts = repoPath.split("/");
  if (parts.length < 3) return false;
  if (parts[parts.length - 2] !== ASSETS_DIR) return false;
  for (let i = 0; i < parts.length - 2; i++) {
    if (parts[i].startsWith(".")) return false;
  }
  if (parts[parts.length - 1].startsWith(".")) return false;
  return true;
}

export function cleanAssetFileName(
  name: string,
  fallbackStem = "image",
): string {
  const normalized = name.normalize("NFC").trim();
  const { stem: rawStem, ext: rawExt } = splitFileName(normalized);

  let ext = "";
  if (rawExt) {
    const cleanedExtBody = rawExt
      .slice(1)
      .replace(FORBIDDEN_FILE_CHARS_RE, "-")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (cleanedExtBody.length > 0 && !cleanedExtBody.endsWith(".")) {
      ext = `.${cleanedExtBody}`;
    }
  }
  if (utf8ByteLength(ext) > 64) {
    ext = trimToUtf8Bytes(ext, 64).replace(/\.+$/, "");
    if (ext === ".") ext = "";
  }

  let fallback = sanitizeStem(fallbackStem.normalize("NFC"));
  if (!fallback || WINDOWS_RESERVED_RE.test(fallback)) {
    fallback = "image";
  }

  let stem = sanitizeStem(rawStem);
  if (!stem || WINDOWS_RESERVED_RE.test(stem)) {
    stem = fallback;
  }

  const maxStemBytes = Math.max(1, 255 - utf8ByteLength(ext));
  if (utf8ByteLength(stem) > maxStemBytes) {
    stem = trimToUtf8Bytes(stem, maxStemBytes).replace(/[.\s]+$/g, "");
    if (!stem || WINDOWS_RESERVED_RE.test(stem)) {
      stem = trimToUtf8Bytes(fallback, maxStemBytes) || "image";
    }
  }

  return `${stem}${ext}`;
}

export function uniqueAssetName(desired: string, existing: string[]): string {
  const normDesired = desired.normalize("NFC");
  const taken = new Set(existing.map((e) => e.normalize("NFC").toLowerCase()));
  if (!taken.has(normDesired.toLowerCase())) {
    return normDesired;
  }

  const { stem, ext } = splitFileName(normDesired);
  const extBytes = utf8ByteLength(ext);

  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const maxStemBytes = Math.max(1, 255 - extBytes - utf8ByteLength(suffix));
    const trimmedStem =
      utf8ByteLength(stem) > maxStemBytes
        ? trimToUtf8Bytes(stem, maxStemBytes).replace(/[.\s]+$/g, "") || "image"
        : stem;
    const candidate = `${trimmedStem}${suffix}${ext}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}

export function formatAssetLinkTarget(
  pagePath: string,
  fileName: string,
): string {
  if (!pagePath || !isSafeRelativePath(pagePath)) {
    throw new AttachmentError("invalid-name", "Page path is empty or invalid.");
  }
  const slash = pagePath.lastIndexOf("/");
  const pageName = slash === -1 ? pagePath : pagePath.slice(slash + 1);
  return `${encodeSegment(pageName)}/${ASSETS_DIR}/${encodeSegment(fileName)}`;
}

export function formatImageMarkdown(
  pagePath: string,
  fileName: string,
  alt = "",
): string {
  const cleanAlt = alt
    .replace(/[\r\n[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `![${cleanAlt}](${formatAssetLinkTarget(pagePath, fileName)})`;
}

export function resolveAssetLink(
  pagePath: string,
  rawTarget: string,
): string | null {
  if (!pagePath || !isSafeRelativePath(pagePath)) return null;

  let target = rawTarget.trim();
  if (!target) return null;

  if (target.startsWith("<") && target.endsWith(">")) {
    target = target.slice(1, -1).trim();
    if (!target || target.includes("<") || target.includes(">")) return null;
  }

  if (
    target.includes("\\") ||
    target.includes("\0") ||
    target.includes("\r") ||
    target.includes("\n") ||
    target.startsWith("/") ||
    URI_SCHEME_RE.test(target)
  ) {
    return null;
  }

  if (target.startsWith("./")) {
    target = target.slice(2);
  }
  if (!target) return null;

  const rawSegments = target.split("/");
  if (rawSegments.length < 3) return null;

  const decoded: string[] = [];
  for (const seg of rawSegments) {
    if (!seg || seg === "." || seg === "..") return null;
    let dec: string;
    try {
      dec = decodeURIComponent(seg).normalize("NFC");
    } catch {
      return null;
    }
    if (
      !dec ||
      dec === "." ||
      dec === ".." ||
      dec.includes("/") ||
      dec.includes("\\") ||
      dec.includes("\0")
    ) {
      return null;
    }
    decoded.push(dec);
  }

  if (decoded[decoded.length - 2] !== ASSETS_DIR) {
    return null;
  }

  const slash = pagePath.lastIndexOf("/");
  const parent = slash === -1 ? "" : pagePath.slice(0, slash);
  const rel = decoded.join("/");
  const resolved = parent === "" ? rel : `${parent}/${rel}`;
  return isPageAssetPath(resolved) ? resolved : null;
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
): { closeBracket: number; hasNestedBracket: boolean } | null {
  let depth = 1;
  let hasNestedBracket = false;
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
      hasNestedBracket = true;
    } else if (ch === "]" && !isEscaped(text, i, lineStart)) {
      depth--;
      if (depth === 0) {
        return { closeBracket: i, hasNestedBracket };
      }
    }
    i++;
  }
  return null;
}

interface ParsedDestination {
  destStart: number;
  destEnd: number;
  isAngle: boolean;
  closeParen: number;
}

function parseLinkDestination(
  text: string,
  openParen: number,
  lineStart: number,
  lineEnd: number,
): ParsedDestination | null {
  let pos = openParen + 1;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
  }
  if (pos >= lineEnd || text[pos] === ")") return null;

  let destStart: number;
  let destEnd: number;
  let isAngle = false;

  if (text[pos] === "<") {
    isAngle = true;
    destStart = pos + 1;
    let k = destStart;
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
    destEnd = found;
    pos = found + 1;
  } else {
    destStart = pos;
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
    if (parenDepth !== 0 || pos === destStart) return null;
    destEnd = pos;
  }

  // Skip whitespace and optional link title before closing ")"
  let wsCount = 0;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
    wsCount++;
  }

  if (pos < lineEnd && text[pos] === ")") {
    return { destStart, destEnd, isAngle, closeParen: pos };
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
        return { destStart, destEnd, isAngle, closeParen: pos };
      }
    }
  }

  return null;
}

function rewriteDestination(
  dest: string,
  isAngle: boolean,
  oldKey: string,
  normNew: string,
): string | null {
  let prefix = "";
  let rest = dest;
  if (rest.startsWith("./")) {
    prefix = "./";
    rest = rest.slice(2);
  }
  if (URI_SCHEME_RE.test(rest) || rest.startsWith("/")) {
    return null;
  }

  const slash1 = rest.indexOf("/");
  if (slash1 <= 0) return null;

  const firstSeg = rest.slice(0, slash1);
  const afterFirst = rest.slice(slash1 + 1);
  if (!afterFirst.startsWith(`${ASSETS_DIR}/`)) {
    return null;
  }

  const filePart = afterFirst.slice(ASSETS_DIR.length + 1);
  if (!filePart || filePart.includes("/")) {
    return null;
  }

  let decodedFile: string;
  try {
    decodedFile = decodeURIComponent(filePart);
  } catch {
    return null;
  }
  if (!decodedFile || decodedFile.startsWith(".") || decodedFile.includes("/")) {
    return null;
  }

  let decodedFirst: string;
  try {
    decodedFirst = decodeURIComponent(firstSeg).normalize("NFC");
  } catch {
    return null;
  }

  if (decodedFirst.toLowerCase() !== oldKey) {
    return null;
  }

  const nextSeg = isAngle ? normNew : encodeSegment(normNew);
  const updated = `${prefix}${nextSeg}/${afterFirst}`;
  return updated === dest ? null : updated;
}

export function rewritePageAssetLinks(
  text: string,
  oldPageName: string,
  newPageName: string,
): string {
  if (!oldPageName || !newPageName) return text;
  const oldKey = oldPageName.normalize("NFC").toLowerCase();
  const normNew = newPageName.normalize("NFC");

  const lines = text.split("\n");
  const inFence = computeFencedLines(lines);
  const replacements: Array<{ from: number; to: number; value: string }> = [];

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
          const bracket = findClosingBracket(text, i, lineStart, lineEnd);
          if (
            bracket !== null &&
            bracket.closeBracket + 1 < lineEnd &&
            text[bracket.closeBracket + 1] === "("
          ) {
            const parsed = parseLinkDestination(
              text,
              bracket.closeBracket + 1,
              lineStart,
              lineEnd,
            );
            if (parsed !== null) {
              const dest = text.slice(parsed.destStart, parsed.destEnd);
              const updated = rewriteDestination(
                dest,
                parsed.isAngle,
                oldKey,
                normNew,
              );
              if (updated !== null) {
                replacements.push({
                  from: parsed.destStart,
                  to: parsed.destEnd,
                  value: updated,
                });
              }
              if (!bracket.hasNestedBracket) {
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

  if (replacements.length === 0) return text;

  replacements.sort((a, b) => a.from - b.from);
  let out = "";
  let pos = 0;
  for (const rep of replacements) {
    if (rep.from < pos) continue;
    out += text.slice(pos, rep.from) + rep.value;
    pos = rep.to;
  }
  return out + text.slice(pos);
}

function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

export async function savePageAsset(
  opts: SavePageAssetOptions,
): Promise<SavedPageAsset> {
  const dir = pageAssetsDir(opts.pagePath);

  if (opts.bytes.byteLength === 0) {
    throw new AttachmentError("empty", "Attachment file is empty.");
  }
  if (opts.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentError(
      "too-large",
      `Attachment is larger than ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`,
      MAX_ATTACHMENT_BYTES,
    );
  }

  const trimmedFileName = opts.fileName?.trim() ?? "";
  const mimeExt = imageExtensionForMime(opts.mimeType ?? "");
  let rawName: string;

  if (!trimmedFileName) {
    if (opts.imagesOnly && mimeExt === null) {
      throw new AttachmentError(
        "unsupported-type",
        "Unsupported image type.",
      );
    }
    const now = opts.now ? opts.now() : new Date();
    rawName = `image-${formatUtcTimestamp(now)}${mimeExt ?? ""}`;
  } else {
    rawName = trimmedFileName;
    if (opts.imagesOnly && !isImageFileName(rawName)) {
      if (mimeExt !== null) {
        rawName = `${rawName}${mimeExt}`;
      } else {
        throw new AttachmentError(
          "unsupported-type",
          "Unsupported image type.",
        );
      }
    }
  }

  const cleaned = cleanAssetFileName(rawName);
  if (opts.imagesOnly && !isImageFileName(cleaned)) {
    throw new AttachmentError("unsupported-type", "Unsupported image type.");
  }

  const existingEntries = await opts.fs.list(dir);
  const existingNames = existingEntries.map((e) => e.name);
  const fileName = uniqueAssetName(cleaned, existingNames);
  const repoPath = `${dir}/${fileName}`;

  if (!opts.fs.writeBytes) {
    throw new Error("FileSystem does not support binary writes.");
  }
  await opts.fs.writeBytes(repoPath, opts.bytes);

  return {
    fileName,
    repoPath,
    markdownTarget: formatAssetLinkTarget(opts.pagePath, fileName),
  };
}
