import type { FileSystem } from "./fs";
import { isSameOrInside, remapPath } from "./page-paths";
import { splitPath, type TreeNode } from "./pages";

export const FAVORITES_PATH = ".notes-editor/favorites.json";
export const DEFAULT_FAVORITES_SHOWN = 15;
export const RECENT_LIMIT = 10;

export interface FavoritesData {
  version: 1;
  paths: string[];
}

export function emptyFavorites(): FavoritesData {
  return { version: 1, paths: [] };
}

/** Never throws: missing, empty, or malformed JSON returns `emptyFavorites()`. */
export function parseFavorites(text: string | null): FavoritesData {
  if (text === null || text === "") {
    return emptyFavorites();
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyFavorites();
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return emptyFavorites();
  }

  const obj = raw as Record<string, unknown>;
  const paths: string[] = [];
  if (Array.isArray(obj.paths)) {
    const seen = new Set<string>();
    for (const item of obj.paths) {
      if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        paths.push(item);
      }
    }
  }

  return { version: 1, paths };
}

export function serializeFavorites(data: FavoritesData): string {
  return JSON.stringify(data, null, 2) + "\n";
}

export function isFavorite(data: FavoritesData, path: string): boolean {
  return data.paths.includes(path);
}

/** Returns a new `FavoritesData`: removes `path` if present, otherwise prepends it. */
export function toggleFavorite(data: FavoritesData, path: string): FavoritesData {
  if (data.paths.includes(path)) {
    return {
      version: 1,
      paths: data.paths.filter((p) => p !== path),
    };
  }
  return {
    version: 1,
    paths: [path, ...data.paths],
  };
}

export function remapFavoritesInside(
  data: FavoritesData,
  from: string,
  to: string,
): FavoritesData {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const p of data.paths) {
    const next = remapPath(p, from, to);
    if (!seen.has(next)) {
      seen.add(next);
      paths.push(next);
    }
  }
  return { version: 1, paths };
}

export function forgetFavoritesInside(
  data: FavoritesData,
  path: string,
): FavoritesData {
  return {
    version: 1,
    paths: data.paths.filter((p) => !isSameOrInside(p, path)),
  };
}

function collectTreePaths(nodes: TreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectTreePaths(node.children, out);
    }
  }
}

export function pruneFavoritesToTree(
  data: FavoritesData,
  tree: TreeNode[],
): FavoritesData {
  const valid = new Set<string>();
  collectTreePaths(tree, valid);
  return {
    version: 1,
    paths: data.paths.filter((p) => valid.has(p)),
  };
}

export function recentPagesFromPlaces(
  places: readonly { path: string }[],
  tree: TreeNode[],
  limit: number = RECENT_LIMIT,
): string[] {
  if (limit <= 0) return [];
  const valid = new Set<string>();
  collectTreePaths(tree, valid);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    if (out.length >= limit) break;
    if (valid.has(place.path) && !seen.has(place.path)) {
      seen.add(place.path);
      out.push(place.path);
    }
  }
  return out;
}

export interface SectionTreeRow {
  /** Unique key within the section (e.g. `${rootPath}::${path}`) so duplicate roots/subtrees never collide in React keys. */
  key: string;
  rootPath: string;
  path: string;
  name: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Immediate parent folder name when another root in this section has the same `name` (at depth 0), else null. */
  disambiguator: string | null;
}

function indexTreeNodes(nodes: TreeNode[], out: Map<string, TreeNode>): void {
  for (const node of nodes) {
    out.set(node.path, node);
    if (node.children.length > 0) {
      indexTreeNodes(node.children, out);
    }
  }
}

export function flattenSectionTree(
  rootPaths: readonly string[],
  tree: TreeNode[],
  expandedKeys: ReadonlySet<string>,
): SectionTreeRow[] {
  const byPath = new Map<string, TreeNode>();
  indexTreeNodes(tree, byPath);

  const validRoots: TreeNode[] = [];
  const seenRoots = new Set<string>();
  for (const rootPath of rootPaths) {
    if (seenRoots.has(rootPath)) continue;
    const node = byPath.get(rootPath);
    if (!node) continue;
    seenRoots.add(rootPath);
    validRoots.push(node);
  }

  const nameCounts = new Map<string, number>();
  for (const node of validRoots) {
    nameCounts.set(node.name, (nameCounts.get(node.name) ?? 0) + 1);
  }

  const rows: SectionTreeRow[] = [];

  const emitChildren = (rootPath: string, children: TreeNode[], depth: number) => {
    for (const child of children) {
      const key = `${rootPath}::${child.path}`;
      const hasChildren = child.children.length > 0;
      const expanded = hasChildren && expandedKeys.has(key);
      rows.push({
        key,
        rootPath,
        path: child.path,
        name: child.name,
        depth,
        hasChildren,
        expanded,
        disambiguator: null,
      });
      if (expanded) {
        emitChildren(rootPath, child.children, depth + 1);
      }
    }
  };

  for (const root of validRoots) {
    const rootPath = root.path;
    const key = `${rootPath}::${rootPath}`;
    const hasChildren = root.children.length > 0;
    const expanded = hasChildren && expandedKeys.has(key);
    let disambiguator: string | null = null;
    if ((nameCounts.get(root.name) ?? 0) > 1) {
      const parent = splitPath(rootPath).parent;
      if (parent !== "") {
        disambiguator = splitPath(parent).name;
      }
    }
    rows.push({
      key,
      rootPath,
      path: rootPath,
      name: root.name,
      depth: 0,
      hasChildren,
      expanded,
      disambiguator,
    });
    if (expanded) {
      emitChildren(rootPath, root.children, 1);
    }
  }

  return rows;
}

export class FavoritesStore {
  private readonly fs: FileSystem;
  private readonly file: string;

  constructor(fs: FileSystem, file: string = FAVORITES_PATH) {
    this.fs = fs;
    this.file = file;
  }

  async load(): Promise<FavoritesData> {
    try {
      if ((await this.fs.exists(this.file)) !== "file") {
        return emptyFavorites();
      }
      const text = await this.fs.readText(this.file);
      return parseFavorites(text);
    } catch {
      return emptyFavorites();
    }
  }

  async save(data: FavoritesData): Promise<void> {
    await this.fs.writeText(this.file, serializeFavorites(data));
  }
}
