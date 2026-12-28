# Task 079: Clear Non-Blocking Sync Loading State on Empty Page & Sidebar

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
When an account is syncing on an empty workspace (for example right after signing in on the web version or a new device), make it unmistakably clear that notes are actively downloading — with clean icons and without blocking the user from creating a new note:
1. **Empty page area (`PageView.tsx`):** Show a clear spinning sync icon + `"Syncing your notes…"` + subtle helper text + a working **`+ New page`** button (not blocked!) when syncing with no pages yet; show a clean document icon + `"No pages yet"` + **`+ New page`** button when truly empty; and keep `"Choose a page"` (with subtle `"Syncing…"` indicator if syncing + **`+ New page`** button) when pages already exist.
2. **Empty sidebar (`PageTree.tsx`):** When `rows.length === 0 && syncStatus.kind === "syncing"`, show a small spinning sync icon + `"Syncing your notes…"` instead of `"No pages yet"`.
3. **Sync status button (`PageTree.tsx`):** When `syncStatus.kind === "syncing"`, render a crisp spinning sync SVG icon in the footer status button instead of a static dot.

## Read first
- `src/ui/PageView.tsx` (lines 158–167 empty state).
- `src/ui/PageTree.tsx` (lines 415–426 `syncStatusButton` and lines 1032–1036 `No pages yet`).
- `src/ui/App.tsx` (where `PageView` and `PageTree` are rendered, `currentSyncStatus`, and `startCreate("")`).
- `src/ui/App.css`.
- `AGENTS.md` (zero new dependencies; never edit `tests/`).

## Steps

### 1. Create a tiny pure empty-state helper `emptyPageState` in `src/core/sync-status.ts` (or `src/ui/PageView.tsx`)
- Export `emptyPageState(params: { hasPages: boolean; syncing: boolean }): { kind: "syncing-empty" | "empty" | "choose"; title: string; subtitle: string | null }` from `src/core/sync-status.ts`:
  - `!hasPages && syncing`:
    - `kind: "syncing-empty"`
    - `title: "Syncing your notes…"`
    - `subtitle: "Downloading pages from your account. You can already start a new note."`
  - `!hasPages && !syncing`:
    - `kind: "empty"`
    - `title: "No pages yet"`
    - `subtitle: "Create your first page to start writing."`
  - `hasPages`:
    - `kind: "choose"`
    - `title: "Choose a page"`
    - `subtitle: syncing ? "Syncing latest changes…" : null`

### 2. Upgrade the empty page area in `src/ui/PageView.tsx`
- Add optional props to `PageViewProps`:
  - `syncing?: boolean`
  - `hasPages?: boolean`
  - `onNewPage?: () => void`
- When `openPath === null`:
  - Compute `const emptyState = emptyPageState({ hasPages: hasPages ?? tree.length > 0, syncing: syncing ?? false });`
  - Render inside `.page-empty`:
    - Icon:
      - If `emptyState.kind === "syncing-empty"`: a crisp monochrome rotating sync/refresh SVG icon (`className="page-empty-icon sync-spin"`, `aria-hidden="true"`).
      - Otherwise: a crisp subtle monochrome document SVG icon (`className="page-empty-icon"`, `aria-hidden="true"`).
    - Title: `<div className="page-empty-title">{emptyState.title}</div>` (using `role="status"` / `aria-live="polite"` when syncing).
    - Subtitle (if `emptyState.subtitle`):
      - If `emptyState.kind === "choose"` and `syncing`: show a small inline spinning sync icon next to `emptyState.subtitle`.
      - Otherwise render `<p className="page-empty-subtitle">{emptyState.subtitle}</p>`.
    - Action button (when `onNewPage` is provided): a clean, **never-disabled** button (`className="page-empty-action-btn"`) with a `+` icon + `"New page"` calling `onNewPage`.

### 3. Upgrade the empty sidebar message & footer sync icon in `src/ui/PageTree.tsx`
- In `syncStatusButton` (around line 423):
  - When `syncStatus.kind === "syncing"`, render a small spinning sync SVG icon (`className="sync-status-spinner sync-spin"`, `aria-hidden="true"`) instead of the static dot! Keep `dotClassFor(syncStatus)` for all other states.
- In the empty tree message (around line 1034):
  - When `syncStatus.kind === "syncing"`, render a compact inline row (`className="tree-message tree-syncing-msg"`) with a small spinning sync SVG icon + `"Syncing your notes…"` instead of `"No pages yet"`.
  - When not syncing, keep `"No pages yet"`.

### 4. Wire props in `src/ui/App.tsx`
- Pass `syncing={currentSyncStatus.kind === "syncing"}`, `hasPages={tree.length > 0}`, and `onNewPage={() => startCreate("")}` to `<PageView />`.

### 5. Styling in `src/ui/App.css`
- Add `@keyframes notes-spin` (smooth 1s linear rotation) and `.sync-spin` (disabled under `@media (prefers-reduced-motion: reduce)`).
- Style `.page-empty` (centered vertical column, generous breathing room, crisp subtle icon, muted subtitle, clean `+ New page` button matching existing UI tokens) and `.tree-syncing-msg` / `.sync-status-spinner`.

## Screenshots
Save in `tasks/screenshots/079/`:
1. `01-syncing-empty-state.png` — Empty workspace while `syncStatus.kind === "syncing"`, showing the spinning sync icon + `"Syncing your notes…"` in both the sidebar and the main empty pane, with the non-blocking **`+ New page`** button visible and enabled.

## Tests
`tests/sync-empty-loading-state.test.ts` covers:
- `emptyPageState` for all 4 combinations of `{ hasPages, syncing }`.
- `PageView.tsx` wires `emptyPageState`, `sync-spin`, `onNewPage`, and `"New page"` without disabling the button during sync.
- `PageTree.tsx` shows `"Syncing your notes…"` and spinning sync icon when `syncStatus.kind === "syncing"`.
- `App.tsx` passes `syncing`, `hasPages`, and `onNewPage` to `PageView`.

Run:
- `npx vitest run tests/sync-empty-loading-state.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Progress bars / per-file byte counters during sync.
- Blocking or disabling note creation while sync is running.
- Any new npm or Cargo dependencies.

## Done when
- [x] `emptyPageState` is exported from `src/core/sync-status.ts`.
- [x] `PageView.tsx` shows clear icon-led syncing/empty/choose states with a non-blocking `+ New page` button.
- [x] `PageTree.tsx` shows `"Syncing your notes…"` with spinning icon on empty sidebar and a spinning icon in the footer sync status button while syncing.
- [x] `App.tsx` passes `syncing`, `hasPages`, and `onNewPage` to `PageView`.
- [x] `App.css` adds `@keyframes notes-spin` (with `prefers-reduced-motion` support) and clean empty-state styling.
- [x] Screenshot saved in `tasks/screenshots/079/`.
- [x] `tests/sync-empty-loading-state.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
