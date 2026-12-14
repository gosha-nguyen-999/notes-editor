# Task 054: Search hierarchy, sidebar polish (Recent above Favorites + disambiguator + explicit Recent), and Notion numbered-list import fix

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fix four real-world UX & import issues reported while testing `0.2.0+053`:
1. **Sidebar section order & disambiguator fix:**
   - Move **Recent** **above** **Favorites** (`Search` → `Recent` → `Favorites` → `Pages` → `Trash` → `Settings` footer).
   - Fix the duplicate-title disambiguator flex layout so the **main page title never gets crushed** (e.g. `V.. First round interview…`) — the secondary parent path must be smaller, much lighter, and truncate first before the main title shrinks.
2. **Search modal visual hierarchy & cleaner snippets:**
   - Make page titles clearly primary (semibold, primary text color, subtle divider between result groups), parent folder paths clearly secondary (`11.5px`, muted, tail-truncated to the nearest parent folders like `… › Topics for writing › AI and product`), and content snippets clearly distinct (indented with a subtle left border, readable text color, soft `<mark>` highlight pill, and cleaner raw-Markdown stripping).
3. **Fix Notion numbered-list import:**
   - HTML importer: honor `<ol start="N">` and merge consecutive `<ol>` siblings (Notion exports each numbered item as its own `<ol start="N"><li>…</li></ol>`).
   - Markdown importer: renumber consecutive ordered-list items sequentially per nesting level (`1.`, `2.`, `3.`) outside fenced code blocks so Notion's lazy `1.` / `1.` / `1.` numbering becomes proper sequential numbers.
4. **Tighten Recent to explicit opens only (+ Clear / remove `×`):**
   - Track explicitly opened pages in an optional `recent?: string[]` field on `DeviceState` (separate from `places`), so auto-opened fallback pages (startup, delete) and old cursor-restore entries never pollute Recent.
   - Add a subtle **Clear** button on the Recent header and hover **`×`** button on depth-0 Recent rows.

## Read first
- `src/core/device-state.ts` and `tests/device-state.test.ts` (keep `emptyDeviceState()` and `parseDeviceState(null)` shape unchanged for v1 tests!).
- `src/core/search.ts`, `tests/search.test.ts`, `tests/search-and-sidebar.test.ts`, and `src/ui/SearchPanel.tsx`.
- `src/core/notion-import.ts` (`renderListElement`, `renderBlocks`, `convertNotionMarkdown`) and `tests/notion-import.test.ts`.
- `src/ui/PageTree.tsx`, `src/ui/App.tsx`, `src/ui/App.css`.

## Steps

### 1. Explicit Recent tracking in `DeviceState` (`src/core/device-state.ts`)
- Add optional `recent?: string[]` to `DeviceState`.
  - **Important:** Do NOT include `recent` in `emptyDeviceState()` or when missing/empty in `parseDeviceState()` (keep `tests/device-state.test.ts` 100% green!).
- Export pure helpers (tested by `tests/task-054-polish.test.ts`):
  ```ts
  export function recordRecent(
    s: DeviceState,
    path: string,
    limit?: number,
  ): DeviceState;
  export function removeRecent(s: DeviceState, path: string): DeviceState;
  export function clearRecent(s: DeviceState): DeviceState;
  ```
  - `recordRecent(s, path, limit = 10)`: ignores empty `path`; prepends `path`, removes any earlier duplicate, caps to `limit`.
  - `removeRecent(s, path)`: removes `path` from `s.recent`; if empty, omits `recent` from the returned state.
  - `clearRecent(s)`: omits `recent` from the returned state.
  - `parseDeviceState`: when `obj.recent` is a non-empty array of valid non-empty strings, deduplicate and include `recent` (capped at `10`).
  - `remapInside`, `forgetInside`, `pruneToTree`: remap/forget/prune `s.recent` when present (deduplicating on remap, omitting `recent` if it becomes empty).

### 2. Search breadcrumb tail & cleaner snippets (`src/core/search.ts`, `src/ui/SearchPanel.tsx`, `src/ui/App.css`)
- In `src/core/search.ts`:
  - Export `formatBreadcrumbTail(parentPath: string, maxSegments = 3): string`:
    - Splits `parentPath` on `"/"` (ignoring empty segments). Returns `""` if empty.
    - If `segments.length <= maxSegments`, joins with `" › "`.
    - Otherwise returns `"… › " + segments.slice(-maxSegments).join(" › ")`.
  - Improve `cleanSnippet(snippet: Snippet)` (keeping all existing `tests/search-and-sidebar.test.ts` tests 100% green!):
    - Also strip leading Markdown heading prefix (`/^#{1,6}\s+/`) when the highlight `from..to` does not overlap the `#` characters, remapping `from` and `to`.
    - Also strip trailing unmatched `]]` from truncated `[[...` wiki-link fragments when the highlight doesn't overlap `]]`.
- In `src/ui/SearchPanel.tsx` & `src/ui/App.css`:
  - Visually separate each search result group with a subtle bottom border (`border-bottom: 1px solid var(--border)`).
  - **Page title:** `14px`, `font-weight: 600`, `color: var(--text)`.
  - **Parent folder path:** `11.5px`, `color: var(--text-muted)`, `opacity: 0.8`, rendered via `formatBreadcrumbTail(parent, 3)` (full path in `title` attribute).
  - **Content snippets:** clearly set apart below the header with `margin-left: 2px`, `padding-left: 10px`, `border-left: 2px solid var(--border)`, readable text color (`var(--text)` at ~`0.85` opacity), and highlighted matches styled with a soft `<mark>` pill background (not just bold).

### 3. Fix Notion numbered-list import (`src/core/notion-import.ts`)
- **HTML importer (`renderListElement` & `renderBlocks`):**
  - In `renderListElement`, parse `el.attrs.start`: if it's a positive integer, initialize `itemNum` to it instead of always `1`.
  - In `renderBlocks`, when two consecutive rendered blocks are both ordered list blocks (`<ol>` followed by `<ol>`), join them with `"\n"` instead of `"\n\n"` so Notion's per-item `<ol start="1">`, `<ol start="2">` lists merge into a single contiguous list.
- **Markdown importer (`convertNotionMarkdown`):**
  - Add a pure pass `renumberOrderedLists(markdown: string): string` (applied after `normalizeNotionListIndentation`, outside fenced code blocks):
    - Walks line by line, maintaining a per-indent-level counter map for ordered list items (`/^([ \t]*)(\d+)([.)]) (.*)$/`).
    - When encountering an ordered item at indent level `L`:
      - Reset any counters at indent levels `> L` (entering a new parent item restarts its sub-lists at `1`).
      - Increment the counter for level `L` (starting at the first item's number if `> 1`, or `1`), and rewrite its number to that counter while preserving its indent, delimiter (`.` or `)`), and text.
    - When encountering a bullet/checkbox item at indent level `L`: reset counters at levels `>= L`.
    - When encountering any non-list line (blank line, heading, paragraph, etc.): clear all counters.

### 4. Sidebar order, disambiguator priority & explicit Recent (`src/ui/PageTree.tsx`, `src/ui/App.tsx`, `src/ui/App.css`)
- **Order:** render **Recent** **above** **Favorites** (`Search` → `Recent` → `Favorites` → `Pages` → `Trash` → `Settings` footer).
- **Disambiguator layout:** ensure the main page title (`.tree-row-name`) never gets crushed by `.tree-row-disambiguator`:
  - Give `.tree-row-name` priority (`flex: 0 1 auto; min-width: 0;`) and `.tree-row-disambiguator` lower priority (`flex: 1 1 0; min-width: 0; font-size: 11px; color: var(--text-muted); opacity: 0.7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`) — and when a row has a disambiguator, ensure short titles (like `V2`) keep `flex-shrink: 0` up to a sensible minimum (e.g. `min-width: min(100%, 4ch)` or wrapping title with `flex: 0 1 auto; max-width: 75%` + disambiguator `flex: 1 1 0; min-width: 0`) so `V2` NEVER shrinks to `V..`!
- **Explicit Recent wiring (`App.tsx`, `PageTree.tsx`, `SearchPanel.tsx`):**
  - Record into `deviceState.recent` (via `recordRecent`) **only** when the user explicitly opens a page (`openPage` when `opts?.recordLastPage !== false`, i.e., user clicks a page, picks from QuickSwitcher/Search/PageLink, creates or restores a page — NOT on startup auto-open, NOT on delete fallback, and NOT in `handleEditorPlaceChange`!).
  - Feed `recentPaths` (in both `PageTree` and `SearchPanel`) from `deviceState.recent ?? []` filtered to existing tree pages (via `recentPagesFromPlaces((deviceState.recent ?? []).map((path) => ({ path })), tree)`).
  - Add a subtle **"Clear"** button on the Recent section header (calls `clearRecent`) and a subtle hover **`×`** button on depth-0 Recent rows (calls `removeRecent`).

## Screenshots
Save in `tasks/screenshots/054/` (using synthetic test notes only):
1. Desktop: sidebar showing **Recent** above **Favorites**, two `V2` entries where `V2` is fully readable (never `V..`) and the secondary parent path truncates cleanly, plus the `Clear` button on Recent.
2. Desktop: **Search modal** open with a query showing clearly separated result groups, semibold titles, muted tail-truncated breadcrumbs (`… › Topics for writing › AI and product`), and left-bordered `<mark>`-highlighted clean snippets.

## Tests
- `tests/task-054-polish.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Retroactively fixing already-imported Notion notes on disk (only fixes future imports).
- Release builds.

## Done when
- [x] `recordRecent`, `removeRecent`, `clearRecent` implemented in `src/core/device-state.ts` and wired to explicit user opens only (+ Clear / hover `×` in `PageTree.tsx`).
- [x] **Recent** renders above **Favorites**, and `.tree-row-disambiguator` never crushes the main page title.
- [x] `formatBreadcrumbTail` and enhanced `cleanSnippet` implemented in `src/core/search.ts`, and `SearchPanel.tsx` / `App.css` clearly separate titles, muted tail breadcrumbs, and left-bordered `<mark>` snippets.
- [x] Notion HTML (`<ol start>`) and Markdown per-level ordered list renumbering fixed in `src/core/notion-import.ts`.
- [x] Screenshots saved in `tasks/screenshots/054/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
