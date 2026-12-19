# Task 071: Single-line breadcrumb with Notion-style `…` ancestor menu (desktop & mobile)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Keep the top breadcrumb bar strictly **1 line max** on both desktop and mobile (never wrapping onto 2+ lines or changing header height). Deep paths collapse hidden ancestors into a clickable `…` button that opens a floating menu (desktop) or bottom sheet (mobile) to jump to any ancestor in one click, and long individual page names truncate cleanly with ellipsis.

## Read first
- `src/core/tree-view.ts` (`breadcrumb`).
- `src/ui/Breadcrumb.tsx` (current breadcrumb, Explorer-style inline edit mode, and right-click context menu).
- `src/ui/PageView.tsx` and `src/ui/App.tsx` (props passed to `Breadcrumb`).
- `src/ui/App.css` (`.page-header`, `.breadcrumb`, `.breadcrumb-part`, `.breadcrumb-current`, `.row-menu`, `.bottom-sheet`).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Add pure `collapseBreadcrumb` helper in `src/core/tree-view.ts`
Export:
```ts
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

export function collapseBreadcrumb(
  parts: readonly BreadcrumbPart[],
  narrow: boolean,
): CollapsedBreadcrumb
```
- **Desktop (`narrow === false`):**
  - When `parts.length <= 3`: `{ leading: [], hidden: [], trailing: [...parts] }` (no `…`).
  - When `parts.length >= 4`: `{ leading: [parts[0]], hidden: parts.slice(1, -2), trailing: parts.slice(-2) }` (renders as `Root › … › Parent › Current`).
- **Mobile (`narrow === true`):**
  - When `parts.length <= 2`: `{ leading: [], hidden: [], trailing: [...parts] }` (no `…`).
  - When `parts.length >= 3`: `{ leading: [], hidden: parts.slice(0, -1), trailing: [parts[parts.length - 1]] }` (renders as `… › Current`, with every ancestor inside the `…` menu).

### 2. Replace multi-line expansion with `…` ancestor menu in `src/ui/Breadcrumb.tsx`
- Use `collapseBreadcrumb(parts, narrow)` for both desktop and mobile (remove the old `expanded` multi-line state).
- Optional prop `pageIcons?: Readonly<Record<string, string>>` (forwarded from `App.tsx` → `PageView.tsx` → `Breadcrumb.tsx`) so items inside the `…` menu can display their `<PageIcon />` cleanly.
- Render on a single line:
  - `leading` segments (with `title={part.name}`)
  - When `hidden.length > 0`: a clickable `…` button (`.breadcrumb-part.breadcrumb-ellipsis`, `aria-label="Show parent pages"`, `aria-haspopup="menu"`, `aria-expanded={ellipsisOpen}`) followed by `›`.
  - `trailing` segments (with `title={part.name}`; the final segment renders `.breadcrumb-current` with `currentIconNode` + `.breadcrumb-current-name`).
  - On desktop: keep `.breadcrumb-edit-btn` and `.breadcrumb-spacer` right after the last segment so Explorer-style inline editing and right-click context menu continue working seamlessly.
- Clicking `…`:
  - **Desktop (`!narrow`):** opens a viewport-clamped floating `.row-menu.breadcrumb-ellipsis-menu` (`role="menu"`, `aria-label="Parent pages"`) anchored below `…`, listing every `hidden` ancestor in order. Clicking any item calls `onOpenPage(part.path)` and closes the menu. Closes on `Escape`, outside `pointerdown`, entering edit mode, right-click menu open, or `path` change.
  - **Mobile (`narrow`):** opens a `.modal-backdrop.sheet-backdrop` + `.bottom-sheet` (`role="menu"`, `aria-label="Parent pages"`) listing every `hidden` ancestor in order (never wrapping the header onto multiple lines!).

### 3. Enforce single-line truncation in `src/ui/App.css`
- Update `.breadcrumb` to `flex-wrap: nowrap; overflow: hidden;` (strictly 1 line on both desktop and mobile — never wraps!).
- Update `.breadcrumb-part`: `flex: 0 1 auto; min-width: 0; max-width: 180px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` (and `max-width: 120px;` inside `@media (max-width: 699px)`).
- Keep `.breadcrumb-sep`, `.breadcrumb-ellipsis`, `.breadcrumb-icon-btn`, and `.breadcrumb-edit-btn` at `flex: 0 0 auto;`.
- Keep `.breadcrumb-current` at `flex: 0 1 auto; min-width: 0; overflow: hidden;` (with `.breadcrumb-current-name` truncating via `text-overflow: ellipsis; white-space: nowrap;`).
- Style `.breadcrumb-ellipsis-item` inside `.row-menu` / `.bottom-sheet` so optional `<PageIcon />` + ancestor name align cleanly.

## Screenshots
Open the app on sample/test notes with a 5-level nested path (e.g. `Workspace / Projects / Q4 / Launch Checklist / Deep Notes`) — never any real notes repo or private notes — and save screenshots in `tasks/screenshots/071/`:
1. `desktop-single-line-collapsed.png` — desktop view of a 5-level deep page showing strictly 1 line (`Workspace › … › Launch Checklist › Deep Notes`) with the `…` ancestor dropdown open.
2. `mobile-single-line-collapsed.png` — narrow/mobile viewport (`390×844`) of the same deep page showing strictly 1 line (`… › Deep Notes`) with no header wrapping.

## Tests
- `tests/single-line-breadcrumb.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Dynamic pixel-width measurement (`ResizeObserver`) for every intermediate resize step — CSS `nowrap` + `text-overflow: ellipsis` handles arbitrary window widths smoothly on top of the `>3` / `>2` middle collapse.

## Done when
- [x] `collapseBreadcrumb` exported from `src/core/tree-view.ts`.
- [x] `src/ui/Breadcrumb.tsx` uses `collapseBreadcrumb` on both desktop and mobile and opens a floating menu / bottom sheet from `…`.
- [x] `src/ui/App.css` enforces single-line `flex-wrap: nowrap` and ellipsis truncation on desktop and mobile.
- [x] `tests/single-line-breadcrumb.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/071/`.
- [x] Pull request opened with the description from `AGENTS.md`.
