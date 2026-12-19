export const PERSONAL_PAGE_HASH_PREFIX = "#/page/";
export const PUBLIC_SHARE_HASH_PREFIX = "#/p/";
export const SHARE_ID_RE = /^[A-Za-z0-9_-]{8,32}$/;

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

/** Returns true iff `id` is a valid public share identifier. */
export function isValidShareId(id: string): boolean {
  return SHARE_ID_RE.test(id);
}

/** Builds a `#/p/<shareId>` hash fragment, or `""` if `shareId` is invalid. */
export function buildPublicShareHash(shareId: string): string {
  return isValidShareId(shareId)
    ? `${PUBLIC_SHARE_HASH_PREFIX}${shareId}`
    : "";
}

/** Parses `#/p/<id>` or `/p/<id>`, returning `<id>` if valid or `null`. */
export function parsePublicShareHash(hash: string): string | null {
  if (!hash) return null;
  const normalized = hash.startsWith("#") ? hash : `#${hash}`;
  if (!normalized.startsWith(PUBLIC_SHARE_HASH_PREFIX)) return null;
  const id = normalized.slice(PUBLIC_SHARE_HASH_PREFIX.length);
  return isValidShareId(id) ? id : null;
}

/** Strips any existing `#...` fragment and appends `#/p/<shareId>` (or base URL if invalid). */
export function buildPublicShareUrl(
  currentUrl: string,
  shareId: string,
): string {
  const hashIdx = currentUrl.indexOf("#");
  const base = hashIdx === -1 ? currentUrl : currentUrl.slice(0, hashIdx);
  const hash = buildPublicShareHash(shareId);
  return hash ? `${base}${hash}` : base;
}

/**
 * Builds an owner-only `#/page/<encoded-path>` hash fragment for a page path.
 * Returns `""` if `pagePath` has no non-empty segments.
 */
export function buildPersonalPageHash(pagePath: string): string {
  const segments = pagePath
    .split("/")
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0);
  if (segments.length === 0) return "";
  const encoded = segments.map((seg) => encodeURIComponent(seg)).join("/");
  return `${PERSONAL_PAGE_HASH_PREFIX}${encoded}`;
}

/**
 * Parses a `#/page/<encoded-path>` (or `/page/<encoded-path>`) hash into a clean
 * `/`-separated page path, or `null` if non-matching, malformed, or unsafe.
 */
export function parsePersonalPageHash(hash: string): string | null {
  if (!hash) return null;
  const normalized = hash.startsWith("#") ? hash : `#${hash}`;
  if (!normalized.startsWith(PERSONAL_PAGE_HASH_PREFIX)) return null;

  const rest = normalized.slice(PERSONAL_PAGE_HASH_PREFIX.length);
  if (rest.length === 0) return null;

  const rawSegments = rest.split("/");
  const decoded: string[] = [];

  for (const rawSeg of rawSegments) {
    if (rawSeg.length === 0) return null;
    let seg: string;
    try {
      seg = decodeURIComponent(rawSeg);
    } catch {
      return null;
    }
    if (
      seg.length === 0 ||
      seg === "." ||
      seg === ".." ||
      seg.includes("/") ||
      seg.includes("\\") ||
      CONTROL_CHAR_RE.test(seg)
    ) {
      return null;
    }
    decoded.push(seg);
  }

  return decoded.join("/");
}

/**
 * Strips any existing `#...` fragment from `currentUrl` and appends the personal
 * page hash for `pagePath` (or returns the stripped base URL if `pagePath` is empty).
 */
export function buildPersonalPageUrl(
  currentUrl: string,
  pagePath: string,
): string {
  const hashIdx = currentUrl.indexOf("#");
  const base = hashIdx === -1 ? currentUrl : currentUrl.slice(0, hashIdx);
  const hash = buildPersonalPageHash(pagePath);
  return hash ? `${base}${hash}` : base;
}
