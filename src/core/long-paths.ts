export const WINDOWS_MAX_PATH = 259;

/** Hides \\?\ and \\?\UNC\ for display. */
export function displayRoot(root: string): string {
  if (/^\\\\\?\\UNC\\/i.test(root)) {
    return "\\\\" + root.slice(8);
  }
  if (root.startsWith("\\\\?\\")) {
    return root.slice(4);
  }
  return root;
}

/** UTF-16 length of root + "\" + rel, dropping separators at the end of root and the start of rel. */
export function windowsPathLength(root: string, rel: string): number {
  const cleanRoot = displayRoot(root).replace(/[\\/]+$/, "");
  const cleanRel = rel.replace(/^[\\/]+/, "");
  if (cleanRel.length === 0) {
    return cleanRoot.length;
  }
  return cleanRoot.length + 1 + cleanRel.length;
}

export function isLongWindowsPath(root: string, rel: string): boolean {
  return windowsPathLength(root, rel) > WINDOWS_MAX_PATH;
}

/** The ones over the limit, longest first, then by path. */
export function longPaths(
  root: string,
  rels: string[],
): { path: string; length: number }[] {
  const over: { path: string; length: number }[] = [];
  for (const rel of rels) {
    const length = windowsPathLength(root, rel);
    if (length > WINDOWS_MAX_PATH) {
      over.push({ path: rel, length });
    }
  }
  over.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (a.path < b.path) return -1;
    if (a.path > b.path) return 1;
    return 0;
  });
  return over;
}
