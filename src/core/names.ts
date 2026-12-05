export type NameError = "empty" | "forbidden-char" | "leading-dot" | "reserved";

export type NameResult =
  | { ok: true; name: string; trimmed: boolean }
  | { ok: false; error: NameError; char?: string };

export const MAX_NAME_BYTES = 252; // 255-byte file name limit minus ".md"

const TRAILING_DOTS_AND_SPACES_RE = /[. ]+$/;
const FORBIDDEN_CHAR_RE = /[\\/:*?"<>|\u0000-\u001F]/;
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const utf8Encoder = new TextEncoder();
const graphemeSegmenter = new Intl.Segmenter(undefined, {
  granularity: "grapheme",
});
const naturalCollator = new Intl.Collator("vi", {
  numeric: true,
  sensitivity: "base",
});

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

/** Clean a page title typed by the user, or reject it. */
export function cleanPageName(input: string): NameResult {
  // 1. Normalise to NFC
  // 2. Remove trailing dots and spaces
  let name = input.normalize("NFC").replace(TRAILING_DOTS_AND_SPACES_RE, "");

  // 3. Empty or only whitespace
  if (name.trim().length === 0) {
    return { ok: false, error: "empty" };
  }

  // 4. Starts with "."
  if (name.startsWith(".")) {
    return { ok: false, error: "leading-dot" };
  }

  // 5. Forbidden characters or control characters (U+0000–U+001F)
  const forbiddenMatch = FORBIDDEN_CHAR_RE.exec(name);
  if (forbiddenMatch) {
    return { ok: false, error: "forbidden-char", char: forbiddenMatch[0] };
  }

  // 6. Windows reserved device names (case-insensitive)
  if (WINDOWS_RESERVED_RE.test(name)) {
    return { ok: false, error: "reserved" };
  }

  // 7. Trim to MAX_NAME_BYTES at a whole grapheme cluster, then clean trailing dots/spaces
  let trimmed = false;
  if (utf8ByteLength(name) > MAX_NAME_BYTES) {
    let fitted = "";
    let bytes = 0;

    for (const { segment } of graphemeSegmenter.segment(name)) {
      const segmentBytes = utf8ByteLength(segment);
      if (bytes + segmentBytes > MAX_NAME_BYTES) {
        break;
      }
      fitted += segment;
      bytes += segmentBytes;
    }

    name = fitted.replace(TRAILING_DOTS_AND_SPACES_RE, "");
    trimmed = true;

    if (name.trim().length === 0) {
      return { ok: false, error: "empty" };
    }
    if (WINDOWS_RESERVED_RE.test(name)) {
      return { ok: false, error: "reserved" };
    }
  }

  return { ok: true, name, trimmed };
}

/** Returns the sibling that `name` would clash with, or null.
 *  `self` is the page's current name when renaming. Changing only the capitals of yourself is allowed. */
export function findClash(
  name: string,
  siblings: string[],
  self?: string,
): string | null {
  const target = name.normalize("NFC").toLowerCase();

  for (const sibling of siblings) {
    if (self !== undefined && sibling === self) {
      continue;
    }
    if (sibling.normalize("NFC").toLowerCase() === target) {
      return sibling;
    }
  }

  return null;
}

/** Natural, case-insensitive order: "Week 2" before "Week 10". */
export function compareNatural(a: string, b: string): number {
  const cmp = naturalCollator.compare(a, b);
  if (cmp !== 0) {
    return cmp;
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
