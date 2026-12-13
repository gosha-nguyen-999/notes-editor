# Task 052: Search modal & Sidebar overhaul (Favorites, Recent, Trash, Settings footer, resizable width, compact tree)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Upgrade navigation, search, and sidebar ergonomics across desktop and mobile:
1. **Proper Search modal** (~`680px` centered overlay on desktop, full-screen on mobile) replacing the cramped sidebar search panel, plus a visible **`🔍 Search`** button near the top of the sidebar, readable titles, breadcrumb paths, recent pages when empty, and clean snippets (stripping raw Markdown link URLs).
2. **Synced Favorites & Recent sidebar sections:**
   - **Favorites** stored in `.notes-editor/favorites.json` (automatically synced across Windows & Android via GitHub, auto-updated on rename/move/delete), showing up to **15** notes by default with a **"See more"** button (expanded state not persisted). Star/unstar from the page header and row `⋯` menu.
   - **Recent** showing the **10** most recently visited notes (from `device-state.json`).
3. **Trash section with icon & Settings footer:**
   - Move **Trash** out of the bottom footer into its own sidebar row/section with a trash SVG icon and count badge.
   - Put a **⚙ Settings** button (with gear SVG icon, opening the settings/app menu: GitHub & devices, Notes folder, Import from Notion, Shortcuts) in the bottom footer alongside Sync status.
4. **Resizable desktop sidebar & Notion-style compact tree indentation:**
   - Drag handle on the right edge of the desktop sidebar (`200px`–`480px`, saved per device in `device-state.json`, double-click resets to `260px`).
   - Tighter per-level tree indentation (`--indent: 10px`) so deeply nested notes stay readable.

## Read first
- `src/core/search.ts` and `tests/search.test.ts` (keep `findMatches`, `makeSnippet`, `searchPages` 100% backwards-compatible).
- `src/core/device-state.ts` and `tests/device-state.test.ts` (keep `emptyDeviceState()` and `parseDeviceState(null)` shape unchanged for v1 tests).
- `src/core/sync-plan.ts` (confirms `.json` files under `.notes-editor/` sync automatically).
- `src/ui/SearchPanel.tsx`, `src/ui/QuickSwitcher.tsx` (modal overlay & keyboard nav pattern).
- `src/ui/PageTree.tsx`, `src/ui/PageView.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`, `src/ui/App.css`, `src/ui/theme.css`.

## Steps

### 1. Clean search snippets (`src/core/search.ts`)
- Keep `findMatches`, `makeSnippet`, and `searchPages` unchanged so `tests/search.test.ts` stays 100% green.
- Export `cleanSnippet(snippet: Snippet): Snippet`:
  - Cleans raw Markdown syntax in `snippet.text` for display while remapping `from` and `to` onto the cleaned string:
    - Markdown links `[label](url)` → `label` (if `snippet.from..snippet.to` overlaps the `(url)` part itself, leave that link intact so the highlighted match stays visible!).
    - Page links `[[target|label]]` → `label`, and `[[target]]` → last path segment of `target` (same overlap guard: if the match is inside the hidden target part of `[[target|label]]`, leave it readable).
    - Images `![alt](url)` → `alt` (or `[Image]` if `alt` is empty).
  - Returns `{ text, from, to, line: snippet.line }` with `0 <= from <= to <= text.length`.

### 2. Synced Favorites & Recent helpers (`src/core/favorites.ts`)
Pure TypeScript with no React or DOM imports. `tests/search-and-sidebar.test.ts` relies on these exact exports:
```ts
import type { FileSystem } from "./fs";
import type { TreeNode } from "./pages";

export const FAVORITES_PATH = ".notes-editor/favorites.json";
export const DEFAULT_FAVORITES_SHOWN = 15;
export const RECENT_LIMIT = 10;

export interface FavoritesData {
  version: 1;
  paths: string[];
}

export function emptyFavorites(): FavoritesData;
export function parseFavorites(text: string | null): FavoritesData;
export function serializeFavorites(data: FavoritesData): string;
export function isFavorite(data: FavoritesData, path: string): boolean;
export function toggleFavorite(data: FavoritesData, path: string): FavoritesData;
export function remapFavoritesInside(
  data: FavoritesData,
  from: string,
  to: string,
): FavoritesData;
export function forgetFavoritesInside(
  data: FavoritesData,
  path: string,
): FavoritesData;
export function pruneFavoritesToTree(
  data: FavoritesData,
  tree: TreeNode[],
): FavoritesData;
export function recentPagesFromPlaces(
  places: readonly { path: string }[],
  tree: TreeNode[],
  limit?: number,
): string[];

export class FavoritesStore {
  constructor(fs: FileSystem, file?: string);
  load(): Promise<FavoritesData>;
  save(data: FavoritesData): Promise<void>;
}
```
Exact rules:
- `parseFavorites`: never throws; missing/empty/malformed JSON returns `emptyFavorites()`; drops non-string, empty, or duplicate paths.
- `serializeFavorites`: pretty-printed JSON (`JSON.stringify(data, null, 2) + "\n"`).
- `toggleFavorite`: returns a new `FavoritesData` (never mutates input); if `path` is present, removes it; if absent, prepends it (`[path, ...data.paths]`).
- `remapFavoritesInside` / `forgetFavoritesInside` / `pruneFavoritesToTree`: same semantics as `remapInside` / `forgetInside` / `pruneToTree` in `src/core/device-state.ts` (using `remapPath` and `isSameOrInside` from `src/core/page-paths.ts`, deduplicating on remap).
- `recentPagesFromPlaces`: collects valid page paths from `tree`, walks `places` in order, deduplicates, filters to valid tree paths, and returns at most `limit` (default `RECENT_LIMIT = 10`) paths.

### 3. Persisted desktop sidebar width (`src/core/device-state.ts`)
- Export constants:
  ```ts
  export const DEFAULT_SIDEBAR_WIDTH = 260;
  export const MIN_SIDEBAR_WIDTH = 200;
  export const MAX_SIDEBAR_WIDTH = 480;
  ```
- Add optional `sidebarWidth?: number` to `DeviceState`.
  - **Important:** Do NOT include `sidebarWidth` in `emptyDeviceState()` or when missing/invalid in `parseDeviceState()` (keep `tests/device-state.test.ts` 100% green!).
  - When `obj.sidebarWidth` is a finite number in `parseDeviceState`, clamp it with `clampSidebarWidth` and include it.
- Export:
  ```ts
  export function clampSidebarWidth(width: number): number;
  export function setSidebarWidth(
    s: DeviceState,
    width: number | null,
  ): DeviceState;
  ```
  - `clampSidebarWidth`: rounds to nearest integer and clamps to `[MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH]` (returns `DEFAULT_SIDEBAR_WIDTH` if not finite).
  - `setSidebarWidth(s, null)`: returns a new `DeviceState` with `sidebarWidth` omitted.
  - `setSidebarWidth(s, width)`: returns a new `DeviceState` with `sidebarWidth: clampSidebarWidth(width)`.
- Preserve `s.sidebarWidth` (when defined) in `remapInside`, `forgetInside`, and `pruneToTree`.

### 4. Search modal UI (`src/ui/SearchPanel.tsx`, `src/ui/App.tsx`, `src/ui/App.css`)
- Convert `SearchPanel` from a sidebar-replacing panel into a proper modal overlay (rendered over the app like `QuickSwitcher`):
  - Desktop: centered card (`width: min(680px, calc(100vw - 32px))`, `max-height: 76vh`), subtle backdrop; clicking backdrop or pressing `Escape` closes it.
  - Mobile / narrow (`< 700px`): full-screen overlay (`inset: 0`).
- Empty query state: displays up to `10` recent pages (using `recentPagesFromPlaces`) under a "Recent" heading, each showing the page title and parent breadcrumb path (e.g. `Work › Projects`).
- Search results: each item shows the full readable page title (never cramped to 240px), parent breadcrumb path underneath, match count badge when > 0, and cleaned snippets (`cleanSnippet(s)`) with highlighted matches.
- Keyboard navigation: `ArrowDown`, `ArrowUp`, `Enter` (opens selected page / match), `Escape` (closes modal).

### 5. Sidebar overhaul & Favorites/Settings UI (`src/ui/PageTree.tsx`, `src/ui/PageView.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`, `src/ui/App.css`, `src/ui/theme.css`)
- **Compact tree indentation (`src/ui/theme.css`, `src/ui/App.css`):**
  - Change `--indent` from `16px` to `10px` and tighten `.tree-arrow` / `.tree-arrow-spacer` width slightly (`16px`) so 5–6+ nested levels fit comfortably like Notion.
- **Resizable desktop sidebar (`src/ui/PageTree.tsx`, `src/ui/App.tsx`, `src/ui/App.css`):**
  - On desktop (`!narrow`), apply `sidebarWidth` (default `DEFAULT_SIDEBAR_WIDTH`) to `.sidebar` and render a right-edge `.sidebar-resize-handle` (`cursor: col-resize`, subtle highlight on hover/drag).
  - Pointer drag updates width smoothly clamped to `200px`–`480px`, persists via `setSidebarWidth` + `DeviceStateStore.save` on pointer up; double-click resets to `260px` (`setSidebarWidth(s, null)`).
- **Sidebar layout (top-to-bottom):**
  1. **Header:** App title + `+` New Page button (mobile keeps sync status compactly if needed).
  2. **`🔍 Search` button** right below the header (visible on both desktop and mobile; opens the Search modal; shows `Ctrl+Shift+F` hint on desktop).
  3. **Favorites section** (collapsible, hidden when empty): renders up to `DEFAULT_FAVORITES_SHOWN` (15) favorited pages. If there are more than 15, renders a **"See more"** button (`See more (${extraCount})`) that expands the remaining items; expanded state is local component state only (resets on reload/restart).
  4. **Recent section** (collapsible, hidden when empty): renders up to `RECENT_LIMIT` (10) recently visited pages (`recentPagesFromPlaces`).
  5. **Pages section:** the existing nested page tree.
  6. **Trash section / row:** placed cleanly below the Pages tree (outside the bottom Settings footer), with a **trash SVG icon**, "Trash" label, and count badge when `trashCount > 0`.
  7. **Bottom footer:** **⚙ Settings** button (with gear SVG icon, opening the app/settings menu — GitHub & devices, Notes folder, Import from Notion, Shortcuts) + **Sync status** indicator (desktop). On narrow/mobile, show **⚙ Settings** in the footer too so it's always easy to find.
- **Star / unstar controls:**
  - Add a compact star toggle button (`☆` / `★`, `aria-label="Add to favorites"` / `"Remove from favorites"`) in `PageView.tsx`'s header toolbar.
  - Add "Add to favorites" / "Remove from favorites" item to `RowMenu.tsx`.
  - Wire `FavoritesStore` in `App.tsx`: load on startup, reload on window focus & after sync, save + notify sync on toggle, and update on rename, move, and trash/delete.

## Screenshots
Save in `tasks/screenshots/052/` (using synthetic test notes only):
1. Desktop: sidebar showing `🔍 Search` button, **Favorites**, **Recent**, deeply nested **Pages** (4–5 levels deep with compact `10px` indentation), **Trash** row with trash icon, and bottom footer with **⚙ Settings** + Sync status (resized slightly wider, e.g. ~320px).
2. Desktop: centered **Search modal** (~680px) open with a search query showing readable titles, breadcrumb paths, and clean snippets (no raw `](https://...)` URLs).
3. Desktop: **Settings** menu opened from the bottom-footer **⚙ Settings** button.
4. Mobile / narrow (~390px): sidebar with `🔍 Search` button, Favorites/Recent/Pages/Trash, and full-screen **Search modal** open (either 1 or 2 shots).

## Tests
- `tests/search-and-sidebar.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`tests/search.test.ts`, `tests/device-state.test.ts`, `tests/settings.test.ts`, etc.), TypeScript, and Cargo tests must still pass.

## Out of scope
- Drag-to-reorder Favorites (keep insertion order, newest starred first).
- Google Drive sync or Web version (those are next after V3 polish).
- Release builds.

## Done when
- [x] `cleanSnippet` implemented in `src/core/search.ts` and Search modal replaces the sidebar search panel on desktop & mobile.
- [x] `src/core/favorites.ts` implemented and synced via `.notes-editor/favorites.json`; Favorites (15 + "See more") and Recent (10) sections wired in sidebar + star toggles in `PageView` and `RowMenu`.
- [x] Trash moved to its own section with icon; **⚙ Settings** button placed in bottom footer.
- [x] Resizable desktop sidebar (`sidebarWidth` persisted in `device-state.json`) and compact `10px` tree indentation implemented.
- [x] Screenshots saved in `tasks/screenshots/052/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
