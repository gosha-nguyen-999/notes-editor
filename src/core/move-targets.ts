import { matchesQuery } from "./fold";
import { isSameOrInside } from "./page-paths";
import { splitPath, type TreeNode } from "./pages";

export interface MoveTarget {
  path: string; // "" for the top level
  label: string; // "Top level", or the names from the top joined with " › "
  depth: number; // 0 for the top level and top-level pages
  current: boolean; // true for the page's current parent (or the top level)
}

/** Places `moving` can go: "Top level" first, then every page in tree order, without `moving` and the pages below it.
 *  With a query, only targets whose label matches (matchesQuery), still in that order. */
export function moveTargets(
  tree: TreeNode[],
  moving: string,
  query: string,
): MoveTarget[] {
  const { parent: currentParent } = splitPath(moving);
  const targets: MoveTarget[] = [
    {
      path: "",
      label: "Top level",
      depth: 0,
      current: currentParent === "",
    },
  ];

  const walk = (nodes: TreeNode[], depth: number): void => {
    for (const node of nodes) {
      if (isSameOrInside(node.path, moving)) {
        continue;
      }
      targets.push({
        path: node.path,
        label: node.path.split("/").join(" › "),
        depth,
        current: node.path === currentParent,
      });
      if (node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(tree, 0);

  if (query.trim() === "") {
    return targets;
  }

  return targets.filter((target) => matchesQuery(target.label, query));
}

/** Whether `sourcePath` can be dropped onto `targetParentPath` (`""` for top level).
 *  Rejects empty sources, self/descendants, and no-op drops onto the current parent. */
export function canDropPage(
  sourcePath: string,
  targetParentPath: string,
): boolean {
  if (sourcePath.trim() === "") {
    return false;
  }
  if (
    targetParentPath !== "" &&
    isSameOrInside(targetParentPath, sourcePath)
  ) {
    return false;
  }
  return splitPath(sourcePath).parent !== targetParentPath;
}
