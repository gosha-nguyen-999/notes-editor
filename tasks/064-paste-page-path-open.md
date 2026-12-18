# Task 064: Paste a page path to open it (Quick Switcher & Search)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let users paste a page path copied from Claude/AI assistants, breadcrumbs, or links (for example `Projects / Client & Internal / Team A / Launch checklist`) straight into **Quick Switcher** (`Ctrl+K`) or **Search** (`Ctrl+Shift+F` / sidebar Search) and press `Enter` to open that page immediately.

Right now:
- Quick Switcher (`src/core/switcher.ts`) splits queries on whitespace and matches against `parentLabel › name`, so `/` separators (`A / B` or `A/B`), `\`, `>`, `.md`, backticks, and `[[...]]` fail to match.
- Search (`src/core/search.ts`) only matches the leaf page title (`name`) or page body text, so pasting any multi-segment path returns zero results.

## Read first
- `src/core/page-paths.ts` and `src/core/fold.ts` (`foldText`).
- `src/core/switcher.ts` and `tests/switcher.test.ts` (all existing v1 tests must stay green).
- `src/core/search.ts` and `tests/search.test.ts` (note: plain single-word queries like `"work"` must still NOT match `"Work/Week 2"`).
- `src/ui/QuickSwitcher.tsx` and `src/ui/SearchPanel.tsx`.

## Steps

### 1. Path parsing & matching helpers (`src/core/page-paths.ts`)
Export two pure helpers from `src/core/page-paths.ts`:

1. `parsePastedPagePath(raw: string): string | null`
   - Trim surrounding whitespace.
   - Strip one outer pair of matching backticks (`` `...` ``), double quotes (`"..."`), or single quotes (`'...'`), then trim again.
   - If wrapped in `[[...]]`, unwrap it; if there is a `|` alias (`[[target|label]]`), keep only `target` before the first `|`. Remember that it had a wikilink wrapper.
   - Determine whether the input looks like a pasted page path:
     - Had a `[[...]]` wrapper, **or**
     - Ends with `.md` (case-insensitive), **or**
     - Contains a path separator (`/`, `\`, `›`, or `>`).
   - If none of those hold, return `null` (so ordinary keyword queries keep their exact existing behavior).
   - Split on `/`, `\`, `›`, and `>` (`/[\/\\›>]+/`), trim each segment, and drop empty segments.
   - Drop any leading ellipsis segments (`"…"` or `"..."`, e.g. from Search modal breadcrumbs like `… › Team A › Checklist`).
   - If the last segment ends with `.md` (case-insensitive), strip `.md` and trim it (drop it if empty).
   - If no segments remain, return `null`; otherwise return `segments.join("/")`.

2. `matchPastedPagePath(pagePath: string, parsedPath: string): 0 | 1 | 2 | null`
   - Compare `foldedPage = foldText(pagePath)` and `foldedQuery = foldText(parsedPath)` (accent- and case-insensitive, including Vietnamese `đ` → `d`).
   - If `foldedQuery === ""`, return `null`.
   - Return:
     - `0` if `foldedPage === foldedQuery` (exact full-path match)
     - `1` if `foldedPage.endsWith(\`/\${foldedQuery}\`)` (exact suffix-path match on a segment boundary)
     - `2` if `foldedPage.includes(foldedQuery)` (partial/prefix path match)
     - `null` otherwise.

### 2. Support pasted paths in Quick Switcher (`src/core/switcher.ts`)
- In `switcherResults(...)`, call `const parsedPath = parsePastedPagePath(trimmedQuery)`.
- When `parsedPath !== null`:
  - Match each page (still skipping `item.path === current`) with `matchPastedPagePath(item.path, parsedPath)`.
  - Use the returned rank (`0 | 1 | 2`) as the sort `group` (exact full path first, then exact suffix, then partial path), breaking ties by `recent` rank then `treeIndex`, and honoring `limit`.
- When `parsedPath === null`, keep the exact existing matching and grouping logic unchanged.

### 3. Support pasted paths in Search (`src/core/search.ts`)
- In `searchPages(pages, query)`, call `const parsedPath = parsePastedPagePath(query)`.
- When `parsedPath !== null`:
  - Find pages where `matchPastedPagePath(page.path, parsedPath) !== null`.
  - Keep them at the top with `titleMatch: true`, sorted by path match rank (`0` exact full path → `1` exact suffix → `2` partial), preserving input order within the same rank. Still compute any body `matches` / `snippets` for those pages if `query` also occurs in their body text (otherwise `matchCount: 0`, `matches: []`, `snippets: []`).
  - Append any remaining body-only matches after the path matches (without duplicates).
- When `parsedPath === null`, keep the exact existing logic unchanged (so `"work"` still does not match `"Work/Week 2"`).

### 4. Subtle placeholder hint (`src/ui/QuickSwitcher.tsx` & `src/ui/SearchPanel.tsx`)
- Update the Quick Switcher input placeholder to `"Go to page or paste a path"`.
- Update the Search modal input placeholder to `"Search notes or paste a path…"`.
- Keep all existing keyboard shortcuts, `aria-label` attributes, and behaviors unchanged (pasting a path and pressing `Enter` opens the highlighted top match immediately).

## Screenshots
Save in `tasks/screenshots/064/` (using synthetic test notes only):
1. Desktop Quick Switcher (`Ctrl+K`) with a pasted spaced-slash path (e.g. `Work / Week 2 / Mon`) showing the matching page highlighted at the top ready for `Enter`.
2. Desktop Search modal (`Ctrl+Shift+F`) with a pasted spaced-slash path showing the matching page at the top.

## Tests
- `tests/paste-page-path.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Adding a new "Copy page path" UI button or custom URL protocol (`notes-editor://`).
- Changing how ordinary (non-path) queries rank in Quick Switcher or Search.
- Release builds.

## Done when
- [x] `parsePastedPagePath` and `matchPastedPagePath` implemented in `src/core/page-paths.ts`.
- [x] `switcherResults` (`src/core/switcher.ts`) and `searchPages` (`src/core/search.ts`) support pasted paths while preserving all existing v1 tests.
- [x] Placeholders updated in `src/ui/QuickSwitcher.tsx` and `src/ui/SearchPanel.tsx`.
- [x] Screenshots saved in `tasks/screenshots/064/`.
- [x] `tests/paste-page-path.test.ts`, `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
