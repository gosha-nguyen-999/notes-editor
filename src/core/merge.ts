import { diff3Merge } from "node-diff3";

/** Line-based three-way merge. The merged text, or null when both sides changed the same lines
 *  (including an edit to a line the other side deleted, and different text added at the same place). */
export function mergeText(
  base: string,
  local: string,
  remote: string,
): string | null {
  if (local === remote || remote === base) {
    return local;
  }
  if (local === base) {
    return remote;
  }

  const regions = diff3Merge(
    local.split("\n"),
    base.split("\n"),
    remote.split("\n"),
    { excludeFalseConflicts: true },
  );

  const lines: string[] = [];
  for (const region of regions) {
    if (region.conflict) {
      return null;
    }
    for (const line of region.ok) {
      lines.push(line);
    }
  }
  return lines.join("\n");
}
