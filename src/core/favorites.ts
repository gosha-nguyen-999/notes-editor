import type { FileSystem } from "./fs";
import { isSameOrInside, remapPath } from "./page-paths";
import type { TreeNode } from "./pages";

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
