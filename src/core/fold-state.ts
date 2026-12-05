import type { FileSystem } from "./fs";
import { isSameOrInside, remapPath } from "./page-paths";
import type { TreeNode } from "./pages";

export const MAX_FOLD_PAGES = 200;

export interface FoldKey {
  line: number;
  text: string;
}

export interface FoldState {
  version: 1;
  pages: { path: string; keys: FoldKey[] }[];
}

export function emptyFoldState(): FoldState {
  return { version: 1, pages: [] };
}

/** Never throws: a missing or broken file gives the empty state; bad entries are dropped. */
export function parseFoldState(text: string | null): FoldState {
  if (text === null || text === "") {
    return emptyFoldState();
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyFoldState();
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return emptyFoldState();
  }

  const obj = raw as Record<string, unknown>;
  const pages: { path: string; keys: FoldKey[] }[] = [];

  if (Array.isArray(obj.pages)) {
    const seenPaths = new Set<string>();
    for (const item of obj.pages) {
      if (pages.length >= MAX_FOLD_PAGES) break;
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        continue;
      }
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.path !== "string" ||
        rec.path.length === 0 ||
        seenPaths.has(rec.path) ||
        !Array.isArray(rec.keys)
      ) {
        continue;
      }

      const keys: FoldKey[] = [];
      for (const k of rec.keys) {
        if (typeof k !== "object" || k === null || Array.isArray(k)) continue;
        const kr = k as Record<string, unknown>;
        if (
          typeof kr.line === "number" &&
          Number.isInteger(kr.line) &&
          kr.line >= 1 &&
          typeof kr.text === "string"
        ) {
          keys.push({ line: kr.line, text: kr.text });
        }
      }

      if (keys.length === 0) continue;

      seenPaths.add(rec.path);
      pages.push({ path: rec.path, keys });
    }
  }

  return { version: 1, pages };
}

export function serializeFoldState(s: FoldState): string {
  return JSON.stringify(s);
}

/** Places the page first; an empty keys array removes the page. */
export function setPageFolds(
  s: FoldState,
  path: string,
  keys: FoldKey[],
): FoldState {
  const rest = s.pages.filter((p) => p.path !== path);
  if (keys.length === 0) {
    return { version: 1, pages: rest };
  }
  const cloned = keys.map((k) => ({ line: k.line, text: k.text }));
  return {
    version: 1,
    pages: [{ path, keys: cloned }, ...rest].slice(0, MAX_FOLD_PAGES),
  };
}

export function foldsOf(s: FoldState, path: string): FoldKey[] {
  const entry = s.pages.find((p) => p.path === path);
  return entry ? entry.keys : [];
}

export function remapFolds(
  s: FoldState,
  from: string,
  to: string,
): FoldState {
  return {
    version: 1,
    pages: s.pages.map((p) => ({
      path: remapPath(p.path, from, to),
      keys: p.keys,
    })),
  };
}

export function forgetFolds(s: FoldState, path: string): FoldState {
  return {
    version: 1,
    pages: s.pages.filter((p) => !isSameOrInside(p.path, path)),
  };
}

function collectPaths(nodes: TreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectPaths(node.children, out);
    }
  }
}

export function pruneFolds(s: FoldState, tree: TreeNode[]): FoldState {
  const valid = new Set<string>();
  collectPaths(tree, valid);
  return {
    version: 1,
    pages: s.pages.filter((p) => valid.has(p.path)),
  };
}

export class FoldStateStore {
  private readonly fs: FileSystem;
  private readonly file: string;

  constructor(fs: FileSystem, file = "folds.json") {
    this.fs = fs;
    this.file = file;
  }

  async load(): Promise<FoldState> {
    try {
      if ((await this.fs.exists(this.file)) !== "file") {
        return emptyFoldState();
      }
      const text = await this.fs.readText(this.file);
      return parseFoldState(text);
    } catch {
      return emptyFoldState();
    }
  }

  async save(s: FoldState): Promise<void> {
    await this.fs.writeText(this.file, serializeFoldState(s));
  }
}
