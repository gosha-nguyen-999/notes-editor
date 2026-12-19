import type { TreeNode } from "./pages";

export interface Row {
  path: string;
  name: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

/** The rows the tree shows, top to bottom. Children appear only when their parent and every ancestor are expanded. */
export function visibleRows(
  tree: TreeNode[],
  expanded: ReadonlySet<string>,
): Row[] {
  const rows: Row[] = [];

  const walk = (nodes: TreeNode[], depth: number): void => {
    for (const node of nodes) {
      const hasChildren = node.children.length > 0;
      const isExpanded = hasChildren && expanded.has(node.path);
      rows.push({
        path: node.path,
        name: node.name,
        depth,
        hasChildren,
        expanded: isExpanded,
      });
      if (isExpanded) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(tree, 0);
  return rows;
}

export interface BreadcrumbPart {
  name: string;
  path: string;
}

export interface CollapsedBreadcrumb {
  /** Leading visible segments before `…` (0 or 1 segment). */
  leading: BreadcrumbPart[];
  /** Hidden ancestor segments shown inside the `…` menu (empty when not collapsed). */
  hidden: BreadcrumbPart[];
  /** Trailing visible segments after `…` (parent + current on desktop, current only on narrow). */
  trailing: BreadcrumbPart[];
}

/** One part per level: "Work/Week 2" → [{name: "Work", path: "Work"}, {name: "Week 2", path: "Work/Week 2"}]. "" → []. */
export function breadcrumb(path: string): BreadcrumbPart[] {
  if (path === "") return [];
  const parts = path.split("/");
  const crumbs: BreadcrumbPart[] = [];
  let current = "";

  for (const part of parts) {
    current = current === "" ? part : `${current}/${part}`;
    crumbs.push({ name: part, path: current });
  }

  return crumbs;
}

/** Collapses deep breadcrumbs for single-line display (desktop: >3 levels → Root › … › Parent › Current; mobile: >2 levels → … › Current). */
export function collapseBreadcrumb(
  parts: readonly BreadcrumbPart[],
  narrow: boolean,
): CollapsedBreadcrumb {
  if (narrow) {
    if (parts.length <= 2) {
      return { leading: [], hidden: [], trailing: [...parts] };
    }
    return {
      leading: [],
      hidden: parts.slice(0, -1),
      trailing: [parts[parts.length - 1]],
    };
  }

  if (parts.length <= 3) {
    return { leading: [], hidden: [], trailing: [...parts] };
  }
  return {
    leading: [parts[0]],
    hidden: parts.slice(1, -2),
    trailing: parts.slice(-2),
  };
}

/** A new set with every parent of `path` expanded (not `path` itself). */
export function expandTo(
  path: string,
  expanded: ReadonlySet<string>,
): Set<string> {
  const next = new Set(expanded);
  if (path === "") return next;

  const parts = path.split("/");
  let current = "";
  for (let i = 0; i < parts.length - 1; i++) {
    current = current === "" ? parts[i] : `${current}/${parts[i]}`;
    next.add(current);
  }

  return next;
}

export type NavKey =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End";

/** Keyboard movement in the tree. Always returns a new `expanded` set. */
export function navigateTree(
  tree: TreeNode[],
  expanded: ReadonlySet<string>,
  selected: string | null,
  key: NavKey,
): { selected: string | null; expanded: Set<string> } {
  const nextExpanded = new Set(expanded);
  const rows = visibleRows(tree, expanded);

  if (rows.length === 0) {
    return { selected: null, expanded: nextExpanded };
  }

  const idx =
    selected === null ? -1 : rows.findIndex((row) => row.path === selected);

  switch (key) {
    case "Home":
      return { selected: rows[0].path, expanded: nextExpanded };

    case "End":
      return { selected: rows[rows.length - 1].path, expanded: nextExpanded };

    case "ArrowDown":
      if (idx === -1) {
        return { selected: rows[0].path, expanded: nextExpanded };
      }
      return {
        selected: rows[Math.min(idx + 1, rows.length - 1)].path,
        expanded: nextExpanded,
      };

    case "ArrowUp":
      if (idx === -1) {
        return { selected: rows[rows.length - 1].path, expanded: nextExpanded };
      }
      return {
        selected: rows[Math.max(idx - 1, 0)].path,
        expanded: nextExpanded,
      };

    case "ArrowRight": {
      if (idx === -1) {
        return { selected: null, expanded: nextExpanded };
      }
      const row = rows[idx];
      if (!row.hasChildren) {
        return { selected: row.path, expanded: nextExpanded };
      }
      if (!row.expanded) {
        nextExpanded.add(row.path);
        return { selected: row.path, expanded: nextExpanded };
      }
      return { selected: rows[idx + 1].path, expanded: nextExpanded };
    }

    case "ArrowLeft": {
      if (idx === -1) {
        return { selected: null, expanded: nextExpanded };
      }
      const row = rows[idx];
      if (row.expanded) {
        nextExpanded.delete(row.path);
        return { selected: row.path, expanded: nextExpanded };
      }
      const slash = row.path.lastIndexOf("/");
      if (slash !== -1) {
        return { selected: row.path.slice(0, slash), expanded: nextExpanded };
      }
      return { selected: row.path, expanded: nextExpanded };
    }
  }
}
