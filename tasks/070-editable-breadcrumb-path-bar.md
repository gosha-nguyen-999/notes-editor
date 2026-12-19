# Task 070: Explorer-style editable breadcrumb path bar & right-click menu

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Make the top breadcrumb bar behave like Windows File Explorer's address bar on desktop:
1. Click empty space to the right of the breadcrumb — or click the subtle hover edit icon — to turn the breadcrumb into a pre-selected inline path input (`Work / Week 2 / Mon`) where `Ctrl+C` copies the path and `Ctrl+V` + `Enter` jumps straight to any pasted path.
2. Right-click the breadcrumb bar to open a floating context menu with **Copy path**, **Copy link**, and **Edit path…**.

## Read first
- `src/core/page-paths.ts` (`parsePastedPagePath`, `matchPastedPagePath`, `foldText`).
- `src/ui/Breadcrumb.tsx`, `src/ui/PageView.tsx`, `src/ui/App.tsx` (`handleCopyLink`, `copyText`, `showNoticeToast`).
- `src/ui/TableMenu.tsx` / `src/ui/ToggleMenu.tsx` (floating `.row-menu` viewport clamping + `Escape` / outside `pointerdown` dismissal).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Add pure display & resolution helpers in `src/core/page-paths.ts`
Export:
1. `formatDisplayPath(path: string): string`
   - Splits `path` on `/` and joins with `" / "` (e.g. `"Work/Week 2/Mon"` → `"Work / Week 2 / Mon"`, `"Inbox"` → `"Inbox"`).
2. `resolveBreadcrumbPath(tree: TreeNode[], rawInput: string): string | null`
   - Trims `rawInput`; returns `null` if empty.
   - Collects all page nodes in `tree` in tree order.
   - First runs `parsePastedPagePath(rawInput)`:
     - When non-null, ranks every page with `matchPastedPagePath(node.path, parsed)` (`0` exact full path → `1` exact suffix → `2` partial) and returns the best-ranked match (first in tree order on tie), or `null` if none match.
   - When `parsePastedPagePath(rawInput)` is `null` (single-segment input without separators/wikilinks/`.md`, e.g. `"Roadmap"` or `"Inbox"`):
     - Strips one outer pair of matching backticks, double quotes, or single quotes if present, then folds via `foldText`.
     - Ranks pages: `0` if `foldText(node.path) === folded`, `1` if `foldText(node.name) === folded`, `2` if `foldText(node.path).includes(folded)`.
     - Returns the best-ranked match (first in tree order on tie), or `null` if none match.

### 2. Upgrade `src/ui/Breadcrumb.tsx` with Explorer-style inline editing & right-click menu
- Extend `BreadcrumbProps`:
  - `tree?: TreeNode[]`
  - `onCopyPath?: (displayPath: string) => void`
  - `onCopyLink?: (path: string) => void`
  - `onNotice?: (message: string) => void`
- **Desktop edit mode (`!narrow`):**
  - Enter edit mode when:
    - Clicking empty space inside `<nav className="breadcrumb">` (i.e. clicking directly on `.breadcrumb` or `.breadcrumb-spacer`, NOT on a segment button, icon button, or edit button).
    - Clicking a subtle hover edit button (`.breadcrumb-edit-btn`, pencil SVG, `aria-label="Edit or copy path"`, `title="Edit or copy path"`, invisible at rest and shown on `.breadcrumb:hover` / `:focus-visible`).
    - Choosing **Edit path…** from the right-click context menu.
  - While in edit mode:
    - Render `<input type="text" className="breadcrumb-path-input" aria-label="Page path" ... />` initialized with `formatDisplayPath(path)` and auto-focused with all text selected (`input.select()`).
    - Do **not** override `contextmenu` while in edit mode so the user can use the browser's native Cut / Copy / Paste menu inside the input.
    - On `Enter`: resolve `resolveBreadcrumbPath(tree ?? [], draft)`:
      - If matched: exit edit mode and call `onOpenPage(matched)`.
      - If not matched: call `onNotice?.("No page matches that path.")` and keep focus/selection on the input so the user can adjust or press `Escape`.
    - On `Escape` or `blur`: exit edit mode cleanly back to breadcrumbs.
  - Always exit edit mode and close the context menu whenever `path` changes.
- **Desktop right-click menu (`!narrow`, when not in edit mode):**
  - `onContextMenu` on `<nav className="breadcrumb">` prevents default browser menu and opens a clamped floating `.row-menu.breadcrumb-menu` (`role="menu"`, `aria-label="Path actions"`) at `(e.clientX, e.clientY)`, closing on `Escape` and outside `pointerdown`.
  - Menu items:
    - **Copy path** → calls `onCopyPath?.(formatDisplayPath(path))` and closes menu.
    - **Copy link** → calls `onCopyLink?.(path)` and closes menu.
    - **Edit path…** → closes menu and enters edit mode (focusing & selecting the full path).

### 3. Wire through `src/ui/PageView.tsx` and `src/ui/App.tsx`
- In `src/ui/App.tsx`:
  - Add `handleCopyPath(displayPath: string)` using `copyText(displayPath)` from `src/platform/index.ts` and `showNoticeToast("Copied path.")` (never calling Tauri directly).
  - Pass `onCopyPath={handleCopyPath}` and `onCopyLink={handleCopyLink}` to `<PageView />`.
- In `src/ui/PageView.tsx`:
  - Forward `tree`, `onCopyPath`, `onCopyLink`, and `onNotice` to `<Breadcrumb />`.

### 4. Style in `src/ui/App.css`
- Use only `src/ui/theme.css` variables:
  - `.breadcrumb-spacer` (`flex: 1 1 auto; min-width: 16px; align-self: stretch; cursor: text;`) so clicking empty space to the right of the path feels natural.
  - `.breadcrumb-edit-btn` (subtle ghost icon button, `opacity: 0` at rest, `opacity: 1` on `.breadcrumb:hover` / `:focus-within` / `:focus-visible`).
  - `.breadcrumb-path-input` (`flex: 1 1 auto; min-width: 0; height: 28px; padding: 0 var(--space-2); border: 1px solid var(--accent); border-radius: var(--radius); background: var(--bg); color: var(--text); font-family: var(--font-ui); font-size: var(--text-size-small); outline: none;`).

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/070/`:
1. `breadcrumb-edit-mode.png` — breadcrumb bar in Explorer-style inline edit mode with the full path selected (`Projects / Subpage / ...`) ready to copy or paste.
2. `breadcrumb-context-menu.png` — right-click floating menu open on the breadcrumb showing `Copy path`, `Copy link`, and `Edit path…`.

## Tests
- `tests/breadcrumb-path-bar.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Autocomplete dropdown inside the breadcrumb input (Quick Switcher `Ctrl+K` already handles live search).
- Mobile/narrow breadcrumb editing (narrow layout keeps compact ellipsis + page menu).

## Done when
- [x] `formatDisplayPath` and `resolveBreadcrumbPath` exported from `src/core/page-paths.ts`.
- [x] `src/ui/Breadcrumb.tsx` supports Explorer-style inline edit mode (empty-space click + hover edit icon) and right-click context menu (`Copy path`, `Copy link`, `Edit path…`).
- [x] `src/ui/PageView.tsx` and `src/ui/App.tsx` wire `tree`, `onCopyPath`, `onCopyLink`, and `onNotice`.
- [x] `src/ui/App.css` styles `.breadcrumb-spacer`, `.breadcrumb-edit-btn`, and `.breadcrumb-path-input` using `theme.css` variables.
- [x] `tests/breadcrumb-path-bar.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/070/`.
- [x] Pull request opened with the description from `AGENTS.md`.
