import { foldText, matchesQuery } from "./fold";
import { matchPastedPagePath, parsePastedPagePath } from "./page-paths";
import { splitPath, type TreeNode } from "./pages";

export interface SwitcherItem {
  path: string;
  name: string;
  parentLabel: string; // parent names joined with " › ", "" for a top-level page
}

const DEFAULT_LIMIT = 50;

/** `recent`: page paths, most recent first. `current`: the open page, never listed.
 *  Blank query: the recent pages that still exist, in that order.
 *  Query: pages whose full label ("Work › Week 2") matches with matchesQuery, in three groups:
 *  name starts with the query, then name contains every word, then the rest (matched through parent names).
 *  Within a group: recent pages first (most recent first), then tree order. At most `limit` results. */
export function switcherResults(
  tree: TreeNode[],
  recent: string[],
  query: string,
  current: string | null,
  limit: number = DEFAULT_LIMIT,
): SwitcherItem[] {
  if (limit <= 0) {
    return [];
  }

  const all: { item: SwitcherItem; treeIndex: number }[] = [];
  const byPath = new Map<string, SwitcherItem>();

  const walk = (nodes: TreeNode[]): void => {
    for (const node of nodes) {
      const { parent, name } = splitPath(node.path);
      const parentLabel = parent === "" ? "" : parent.split("/").join(" › ");
      const item: SwitcherItem = { path: node.path, name, parentLabel };
      all.push({ item, treeIndex: all.length });
      byPath.set(node.path, item);
      if (node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(tree);

  const trimmedQuery = query.trim();
  if (trimmedQuery === "") {
    const out: SwitcherItem[] = [];
    const seen = new Set<string>();
    for (const path of recent) {
      if (out.length >= limit) break;
      if (path === current || seen.has(path)) continue;
      const item = byPath.get(path);
      if (!item) continue;
      seen.add(path);
      out.push(item);
    }
    return out;
  }

  const recentRank = new Map<string, number>();
  for (const path of recent) {
    if (!recentRank.has(path)) {
      recentRank.set(path, recentRank.size);
    }
  }

  const parsedPath = parsePastedPagePath(trimmedQuery);
  const foldedQuery = foldText(trimmedQuery);
  const scored: {
    item: SwitcherItem;
    group: 0 | 1 | 2;
    rank: number;
    treeIndex: number;
  }[] = [];

  for (const { item, treeIndex } of all) {
    if (item.path === current) continue;

    let group: 0 | 1 | 2;
    if (parsedPath !== null) {
      const pathRank = matchPastedPagePath(item.path, parsedPath);
      if (pathRank === null) continue;
      group = pathRank;
    } else {
      const fullLabel =
        item.parentLabel === ""
          ? item.name
          : `${item.parentLabel} › ${item.name}`;
      if (!matchesQuery(fullLabel, trimmedQuery)) continue;

      const foldedName = foldText(item.name);
      if (foldedName.startsWith(foldedQuery)) {
        group = 0;
      } else if (matchesQuery(item.name, trimmedQuery)) {
        group = 1;
      } else {
        group = 2;
      }
    }

    scored.push({
      item,
      group,
      rank: recentRank.get(item.path) ?? Number.POSITIVE_INFINITY,
      treeIndex,
    });
  }

  scored.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.treeIndex - b.treeIndex;
  });

  return scored.slice(0, limit).map((s) => s.item);
}
