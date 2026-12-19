# Task 069: Notion-style note icons (`.notes-editor/icons.json`, emoji & monochrome SVG picker)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Add Notion-style page icons so users can visually scan and navigate their notes faster across the sidebar, page header/breadcrumb, Quick Switcher, and Search — while keeping `.md` files, filenames, sorting, and `[[Page links]]` completely clean. Icons are stored in `.notes-editor/icons.json` (which syncs automatically across GitHub and Google Drive via `src/core/sync-plan.ts`).

## Read first
- `src/core/favorites.ts` (exact blueprint for a synced `.notes-editor/*.json` metadata store and `remap*` / `forget*` / `prune*` lifecycle helpers).
- `src/ui/App.tsx` (how `FavoritesStore` / `updateFavorites` is loaded, reloaded after sync, and remapped on rename, move, duplicate, and trash).
- `src/ui/PageTree.tsx`, `src/ui/PageView.tsx`, `src/ui/Breadcrumb.tsx`, `src/ui/RowMenu.tsx`, `src/ui/QuickSwitcher.tsx`, `src/ui/SearchPanel.tsx`.
- `src/ui/ToggleMenu.tsx` (desktop clamped popover + narrow bottom sheet pattern).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Create `src/core/page-icons.ts` (pure TypeScript, zero new dependencies)
Export the following constants, types, helpers, and store:
- `export const PAGE_ICONS_PATH = ".notes-editor/icons.json";`
- `export interface PageIconsData { version: 1; icons: Record<string, string>; }`
- `export interface EmojiCatalogItem { emoji: string; label: string; keywords: readonly string[]; }`
- `export interface SvgIconCatalogItem { id: SvgIconId; label: string; keywords: readonly string[]; }`
- `export const SVG_ICON_CATALOG: readonly SvgIconCatalogItem[]` — 20 built-in monochrome Notion-style icon IDs (at least: `"book"`, `"calendar"`, `"check"`, `"code"`, `"folder"`, `"home"`, `"inbox"`, `"lightbulb"`, `"list"`, `"lock"`, `"mail"`, `"music"`, `"pen"`, `"pin"`, `"rocket"`, `"sparkles"`, `"star"`, `"target"`, `"users"`, `"wallet"`).
- `export const EMOJI_CATALOG: readonly EmojiCatalogItem[]` — curated set of ~40–50 practical note emojis across planning, study, work, and life.
- Icon value conventions:
  - Built-in SVG icons are stored as `"svg:<id>"` (e.g. `"svg:book"`).
  - Emojis are stored directly as their trimmed Unicode string (e.g. `"📅"`).
  - `export function isSvgIcon(value: string | null | undefined): boolean`
  - `export function svgIconId(value: string | null | undefined): SvgIconId | null` (validates that `<id>` is in `SVG_ICON_CATALOG`; returns `null` otherwise).
- Pure store operations (immutable, never throw):
  1. `emptyPageIcons(): PageIconsData` → `{ version: 1, icons: {} }`.
  2. `parsePageIcons(text: string | null): PageIconsData` — malformed/empty/missing input returns `emptyPageIcons()`; ignores non-string or empty keys/values.
  3. `serializePageIcons(data: PageIconsData): string` — writes `{ version: 1, icons }` with **sorted keys** and `JSON.stringify(..., null, 2) + "\n"` for clean, deterministic sync diffs.
  4. `getPageIcon(data: PageIconsData, path: string): string | null`
  5. `setPageIcon(data: PageIconsData, path: string, icon: string | null): PageIconsData` — pure/immutable; setting `null` or whitespace-only removes `path` from `icons`; non-empty value is trimmed (and capped reasonably, e.g. 32 chars).
  6. `remapPageIconsInside(data: PageIconsData, from: string, to: string): PageIconsData` — remaps `from` and every descendant `from/*` using `remapPath`.
  7. `copyPageIconsInside(data: PageIconsData, from: string, to: string, includeSubPages: boolean): PageIconsData` — copies icon for `from` (and descendants when `includeSubPages` is true) to `to` while preserving existing entries.
  8. `forgetPageIconsInside(data: PageIconsData, path: string): PageIconsData` — drops `path` and every descendant using `isSameOrInside`.
  9. `prunePageIconsToTree(data: PageIconsData, tree: TreeNode[]): PageIconsData` — removes entries whose paths no longer exist in `tree`.
  10. `filterIconCatalog(query: string): { emojis: EmojiCatalogItem[]; svgs: SvgIconCatalogItem[] }` — case-insensitive substring match against `label`, `id`/`emoji`, and `keywords`.
- `export class PageIconsStore` (mirrors `FavoritesStore`: `constructor(fs: FileSystem, file = PAGE_ICONS_PATH)`, `async load(): Promise<PageIconsData>`, `async save(data: PageIconsData): Promise<void>`).

### 2. Create `src/ui/PageIcon.tsx` and `src/ui/IconPicker.tsx`
- `src/ui/PageIcon.tsx`:
  - Renders a page's icon cleanly at a configurable `size` (default `15` px):
    - If `svgIconId(icon)` matches a built-in SVG icon → renders its crisp `16×16` stroke SVG (`stroke="currentColor"`, `fill="none"`, `aria-hidden="true"`).
    - Else if `icon` is a non-empty string → renders `<span className="page-icon-emoji" aria-hidden="true">{icon}</span>`.
    - Else if `showDefault` is true → renders a subtle muted default document SVG (`.page-icon-default`, Notion-style outline page icon).
    - Else renders `null`.
- `src/ui/IconPicker.tsx`:
  - Desktop: floating `.icon-picker` popover clamped inside viewport at `anchor`, closing on `Escape` and outside `pointerdown`.
  - Narrow/phone: `.modal-backdrop.sheet-backdrop` + `.bottom-sheet` (same pattern as `ToggleMenu`/`TableMenu`).
  - Contains:
    - Filter/custom input (`placeholder="Filter or paste emoji…"`) — filters both Emoji and Icons grids; if the user types/pastes a custom emoji (not already matched or directly submitted via Enter / `"Use …"` button), applies it.
    - **Emoji** grid and **Icons** (monochrome SVG) grid (accessible buttons with `title` & `aria-label`).
    - **Remove icon** button (shown when `currentIcon` is non-null).

### 3. Wire icon display & picker across the UI
- `src/ui/App.tsx`:
  - Manage `pageIconsData` via `PageIconsStore` (load alongside `FavoritesStore` on init, folder switch, and sync reload; prune against tree when appropriate; remap on rename & move/drag-and-drop; copy on duplicate; forget on move-to-trash; persist and call `notifyStructuralChange()` when the user picks or removes an icon).
  - Manage `iconPickerState: { path: string; anchor: { x: number; y: number } | null } | null` and render `<IconPicker />`.
- `src/ui/PageTree.tsx`:
  - Accept `pageIcons?: Readonly<Record<string, string>>` and `onOpenIconPicker?: (path: string, anchor: { x: number; y: number } | null) => void`.
  - Show `<PageIcon icon={pageIcons?.[row.path] ?? null} showDefault={true} />` in `PAGES`, `Favorites`, and `Recent` rows (between the expand arrow and the page name). Clicking the icon on desktop (or choosing `"Set icon…"` / `"Change icon…"` from `RowMenu`) opens `<IconPicker />`.
- `src/ui/RowMenu.tsx`:
  - Add optional `hasIcon?: boolean` and `onChangeIcon?: () => void` item (`"Change icon…"` / `"Add icon…"`).
- `src/ui/PageView.tsx` & `src/ui/Breadcrumb.tsx`:
  - Show the open page's icon (or subtle default icon button) right in the page header: clicking the icon next to the current page name in `Breadcrumb` (or an icon button in `headerRightSlot` when no custom icon is set) opens `<IconPicker />` for the open page.
- `src/ui/QuickSwitcher.tsx` & `src/ui/SearchPanel.tsx`:
  - Accept `pageIcons?: Readonly<Record<string, string>>` and render `<PageIcon icon={pageIcons?.[path] ?? null} showDefault={true} />` beside page titles in Quick Switcher rows, Search recent pages, and Search results.
- `src/ui/App.css`:
  - Style `.page-icon`, `.page-icon-default` (subtle `--text-muted` opacity), `.page-icon-emoji`, `.tree-row-icon-btn`, `.icon-picker` (floating card matching `.row-menu`/`.selection-menu`), `.icon-picker-grid`, `.icon-picker-btn` using only `src/ui/theme.css` variables.

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/069/`:
1. `sidebar-and-header-icons.png` — sidebar (`Recent`, `Favorites`, `Pages`) and page header showing custom emoji icons, monochrome SVG icons, and subtle default page icons on untagged notes.
2. `icon-picker-open.png` — floating `<IconPicker />` open showing both Emoji and monochrome SVG icon grids plus filter/remove controls.
3. `switcher-and-search-icons.png` — Quick Switcher (`Ctrl+K`) or Search modal (`Ctrl+Shift+F`) showing page icons beside page names.

## Tests
- `tests/page-icons.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Uploading custom image files as page icons or page cover banners.
- Showing page icons inside inline `[[Page links]]` in the editor body.

## Done when
- [x] `src/core/page-icons.ts` implements the icon catalog, pure helpers, and `PageIconsStore` cleanly with zero new dependencies.
- [x] `src/ui/PageIcon.tsx` and `src/ui/IconPicker.tsx` implement emoji + monochrome SVG rendering and picking (desktop popover + narrow bottom sheet).
- [x] Icons display across `PageTree`, `PageView`/`Breadcrumb`, `QuickSwitcher`, and `SearchPanel`, and remap cleanly on rename, move/drag-and-drop, duplicate, and trash in `App.tsx`.
- [x] `tests/page-icons.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/069/`.
- [x] Pull request opened with the description from `AGENTS.md`.
