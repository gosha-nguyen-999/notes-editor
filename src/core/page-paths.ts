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
