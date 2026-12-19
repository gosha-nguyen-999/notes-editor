import { foldText } from "./fold";
import { PageError, type TreeNode } from "./pages";

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

/** True if `path` is `ancestor` or a page below it. Whole names only: "Workshop" is not inside "Work". */
export function isSameOrInside(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}/`);
}

/** After `from` became `to` (rename or move): the new path of `path`, or `path` unchanged if not affected. */
export function remapPath(path: string, from: string, to: string): string {
  if (path === from) {
    return to;
  }
  if (path.startsWith(`${from}/`)) {
    return `${to}${path.slice(from.length)}`;
  }
  return path;
}

export function remapPaths(
  paths: ReadonlySet<string>,
  from: string,
  to: string,
): Set<string> {
  const next = new Set<string>();
  for (const path of paths) {
    next.add(remapPath(path, from, to));
  }
  return next;
}

/** A new set without `ancestor` and the pages below it. */
export function dropInside(
  paths: ReadonlySet<string>,
  ancestor: string,
): Set<string> {
  const next = new Set<string>();
  for (const path of paths) {
    if (!isSameOrInside(path, ancestor)) {
      next.add(path);
    }
  }
  return next;
}

function countAll(nodes: TreeNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countAll(node.children);
  }
  return total;
}

function findNode(nodes: TreeNode[], path: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === path) {
      return node;
    }
    if (node.children.length > 0) {
      const match = findNode(node.children, path);
      if (match !== null) {
        return match;
      }
    }
  }
  return null;
}

/** Number of pages below `path`, at every level. 0 if it isn't in the tree. */
export function countSubPages(tree: TreeNode[], path: string): number {
  const node = findNode(tree, path);
  if (node === null) {
    return 0;
  }
  return countAll(node.children);
}

/** The message shown to the user for an error from PageStore. See the tests for the exact wording. */
export function pageErrorMessage(err: unknown): string {
  if (err instanceof PageError) {
    switch (err.code) {
      case "invalid-name":
        switch (err.nameError) {
          case "empty":
            return "Enter a name.";
          case "leading-dot":
            return "A name can't start with a dot.";
          case "reserved":
            return "This name is reserved by Windows. Choose another name.";
          case "forbidden-char":
            if (err.char !== undefined && CONTROL_CHAR_RE.test(err.char)) {
              return "A name can't contain tabs or other control characters.";
            }
            return `A name can't contain "${err.char ?? ""}".`;
          default:
            return "Something went wrong. Try again.";
        }
      case "clash":
        return `A page named "${err.clashWith ?? ""}" already exists here.`;
      case "into-itself":
        return "A page can't be moved into itself or its sub-pages.";
      case "not-found":
        return "This page no longer exists.";
    }
  }

  return "Something went wrong. Try again.";
}

const PATH_SEPARATOR_RE = /[\/\\›>]+/;

/**
 * Parses a pasted page path (spaced slashes, breadcrumbs, backslashes, wikilinks, quotes, backticks, `.md`)
 * into a clean `/`-separated path, or returns `null` for ordinary keyword queries.
 */
export function parsePastedPagePath(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;

  // Strip one outer pair of matching backticks, double quotes, or single quotes
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if (
      (first === "`" && last === "`") ||
      (first === '"' && last === '"') ||
      (first === "'" && last === "'")
    ) {
      text = text.slice(1, -1).trim();
    }
  }
  if (!text) return null;

  let hadWikilink = false;
  if (text.startsWith("[[") && text.endsWith("]]")) {
    hadWikilink = true;
    text = text.slice(2, -2);
    const pipeIdx = text.indexOf("|");
    if (pipeIdx !== -1) {
      text = text.slice(0, pipeIdx);
    }
    text = text.trim();
  }
  if (!text) return null;

  const hasMdExt = /\.md$/i.test(text);
  const hasSep = PATH_SEPARATOR_RE.test(text);
  if (!hadWikilink && !hasMdExt && !hasSep) {
    return null;
  }

  const segments = text
    .split(PATH_SEPARATOR_RE)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  // Drop leading ellipsis segments ("…" or "...")
  while (
    segments.length > 0 &&
    (segments[0] === "…" || segments[0] === "...")
  ) {
    segments.shift();
  }

  if (segments.length === 0) return null;

  const lastIdx = segments.length - 1;
  if (/\.md$/i.test(segments[lastIdx])) {
    const stripped = segments[lastIdx].slice(0, -3).trim();
    if (stripped.length === 0) {
      segments.pop();
    } else {
      segments[lastIdx] = stripped;
    }
  }

  if (segments.length === 0) return null;
  return segments.join("/");
}

/**
 * Matches a page's full path against a parsed pasted path (accent- and case-insensitive).
 * Returns 0 (exact full path), 1 (exact suffix on segment boundary), 2 (partial), or null.
 */
export function matchPastedPagePath(
  pagePath: string,
  parsedPath: string,
): 0 | 1 | 2 | null {
  const foldedQuery = foldText(parsedPath);
  if (foldedQuery === "") return null;

  const foldedPage = foldText(pagePath);
  if (foldedPage === foldedQuery) return 0;
  if (foldedPage.endsWith(`/${foldedQuery}`)) return 1;
  if (foldedPage.includes(foldedQuery)) return 2;
  return null;
}

/** Formats a page path with spaced slashes for display (e.g. `"Work/Week 2/Mon"` → `"Work / Week 2 / Mon"`). */
export function formatDisplayPath(path: string): string {
  return path.split("/").join(" / ");
}

function collectTreeNodes(nodes: TreeNode[], out: TreeNode[]): void {
  for (const node of nodes) {
    out.push(node);
    if (node.children.length > 0) {
      collectTreeNodes(node.children, out);
    }
  }
}

/**
 * Resolves a typed or pasted path from the breadcrumb address bar against `tree`.
 * Supports full paths, spaced slashes, breadcrumbs, backslashes, wikilinks, `.md`,
 * suffix matches, and single-segment page names (accent- and case-insensitive).
 */
export function resolveBreadcrumbPath(
  tree: TreeNode[],
  rawInput: string,
): string | null {
  const trimmed = rawInput.trim();
  if (trimmed === "") return null;

  const nodes: TreeNode[] = [];
  collectTreeNodes(tree, nodes);
  if (nodes.length === 0) return null;

  const parsed = parsePastedPagePath(trimmed);
  if (parsed !== null) {
    let bestRank = Infinity;
    let bestPath: string | null = null;
    for (const node of nodes) {
      const rank = matchPastedPagePath(node.path, parsed);
      if (rank !== null && rank < bestRank) {
        bestRank = rank;
        bestPath = node.path;
        if (bestRank === 0) break;
      }
    }
    return bestPath;
  }

  let clean = trimmed;
  if (clean.length >= 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (
      (first === "`" && last === "`") ||
      (first === '"' && last === '"') ||
      (first === "'" && last === "'")
    ) {
      clean = clean.slice(1, -1).trim();
    }
  }

  const folded = foldText(clean);
  if (folded === "") return null;

  let bestRank = Infinity;
  let bestPath: string | null = null;
  for (const node of nodes) {
    let rank: number | null = null;
    const foldedPath = foldText(node.path);
    if (foldedPath === folded) {
      rank = 0;
    } else if (foldText(node.name) === folded) {
      rank = 1;
    } else if (foldedPath.includes(folded)) {
      rank = 2;
    }
    if (rank !== null && rank < bestRank) {
      bestRank = rank;
      bestPath = node.path;
      if (bestRank === 0) break;
    }
  }
  return bestPath;
}
