# Task 053: Expandable sub-pages in Favorites & Recent + fix mass-delete auto-sync loop

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fix two real-world issues spotted immediately after Task 052:
1. **Expandable sub-pages in Favorites & Recent:** just like Notion, any page in **Favorites** or **Recent** that has sub-pages should show a `▸` / `▾` disclosure arrow so you can expand it and browse all of its nested sub-pages right inside that section (plus a subtle parent-name hint when two root items in the same section share the same page title, like two `V2` notes).
2. **Fix mass-delete auto-sync nagging loop:** when a sync hits the `mass-delete` guard and the user clicks **Cancel**, pause background auto-sync (`scheduler.paused = true`) so it stops re-popping the dialog on every autosave/focus until the user manually clicks **Sync now**, confirms **Delete them**, or runs **Reset sync data**.

## Read first
- `src/core/favorites.ts`, `src/core/tree-view.ts`, `src/ui/PageTree.tsx`, `src/ui/App.css`.
- `src/core/sync-status.ts` (`SyncScheduler`), `src/ui/App.tsx` (`runAppSync`, `confirmState.kind === "mass-delete"`).

## Steps

### 1. Expandable section tree helper (`src/core/favorites.ts`)
Export a pure helper (tested by `tests/section-tree-and-sync-pause.test.ts`):
```ts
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

export function flattenSectionTree(
  rootPaths: readonly string[],
  tree: TreeNode[],
  expandedKeys: ReadonlySet<string>,
): SectionTreeRow[];
```
Exact rules:
- Build a `Map<string, TreeNode>` from `tree` (recursively).
- Skip any `rootPath` not present in the map (and deduplicate `rootPaths` preserving order).
- Count how many valid roots share each `node.name`; for any depth-0 root whose `name` appears more than once among the section's roots and whose path has a parent segment (`parentOf(path)`), set `disambiguator` to the immediate parent segment (e.g. `"First round interview"` for `"Work/First round interview/V2"`); otherwise `null`.
- For each root (`depth = 0`), emit a `SectionTreeRow` with `key = `${rootPath}::${node.path}``, `hasChildren = node.children.length > 0`, `expanded = hasChildren && expandedKeys.has(key)`.
- Whenever `expanded` is true, recursively emit `node.children` at `depth + 1` (each with `key = `${rootPath}::${child.path}``, `disambiguator: null`, and expanding further if `expandedKeys.has(childKey)`).

### 2. Render expandable sub-pages in Favorites & Recent (`src/ui/PageTree.tsx`, `src/ui/App.css`)
- Keep separate local `Set<string>` expand states for Favorites (`favExpandedKeys`) and Recent (`recentExpandedKeys`) so expanding a page in Favorites doesn't unexpectedly expand it in Recent or Pages.
- Render **Favorites** (still slicing the top-level roots to `DEFAULT_FAVORITES_SHOWN = 15` unless "See more" is clicked!) and **Recent** using `flattenSectionTree(...)`:
  - Show the `▸` / `▾` disclosure arrow on rows where `hasChildren` is true (using the same compact `10px` per-level indentation as the Pages tree).
  - Keep the star icon on depth-0 Favorite rows (nested children under a Favorite render like normal tree rows without duplicating stars on every child).
  - When `row.disambiguator` is non-null, render a subtle muted parent hint right next to the title (e.g. `V2` `First round…`) so duplicate page names in Recent/Favorites are easy to tell apart.
  - Clicking a row opens the page; clicking the arrow toggles `key` in that section's expanded set; hover/row `⋯` menu still works on every row.

### 3. Fix mass-delete auto-sync nagging loop (`src/core/sync-status.ts`, `src/ui/App.tsx`)
- In `src/core/sync-status.ts`, export a pure helper:
  ```ts
  export function shouldPauseAutoSync(result: SyncResult): boolean;
  ```
  - Returns `true` when `!result.ok && (result.error === "auth" || result.error === "mass-delete")`.
  - Returns `false` for all other results (including `ok: true`, `"offline"`, `"rate-limited"`, `"busy"`, etc.).
- In `src/ui/App.tsx`:
  - In `runAppSync`, when `!res.ok && shouldPauseAutoSync(res)`, set `schedulerRef.current.paused = true` (covering both `"auth"` and `"mass-delete"`).
  - On a successful sync (`res.ok`) or when resetting sync data / signing out / connecting GitHub, ensure `schedulerRef.current.paused = false` (already done on success/connect/reset — verify all paths!).
  - In the `"mass-delete"` `ConfirmDialog` props, set `muted` to:
    `"Canceling pauses auto-sync until you click Sync now or Reset sync data."`

## Screenshots
Save in `tasks/screenshots/053/` (using synthetic test notes only):
1. Desktop: sidebar with **Favorites** and **Recent** showing an expanded page with its nested sub-pages in place, plus two `V2` pages in Recent showing their subtle parent disambiguator.
2. Desktop: the **Delete pages on GitHub?** confirmation dialog showing the updated muted note (if easy to capture via synthetic state, or note in PR if tested via unit test).

## Tests
- `tests/section-tree-and-sync-pause.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Persisting Favorites/Recent expand state across reloads (local component state is fine, matching "See more").
- Changing the mass-delete threshold (`MASS_DELETE_MIN = 10` and `> 50%`).

## Done when
- [x] `flattenSectionTree` implemented in `src/core/favorites.ts` and wired into Favorites & Recent in `src/ui/PageTree.tsx`.
- [x] `shouldPauseAutoSync` implemented in `src/core/sync-status.ts` and wired in `src/ui/App.tsx` so Cancel on mass-delete pauses auto-sync cleanly.
- [x] Screenshots saved in `tasks/screenshots/053/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
