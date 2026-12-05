# Task 013: Search all pages

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Ctrl+Shift+F searches the titles and text of every page, ignoring capitals and Vietnamese accents. Choosing a result opens the page at that match, highlighted, with Next / Previous through the page's matches. Task 012 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Navigation and search" (**Search**, opens at the match), "Shortcuts" (Ctrl+Shift+F), "Performance" (search under 500 ms).
- `src/core/fold.ts`, `src/core/pages.ts`, `src/ui/QuickSwitcher.tsx`, `src/ui/Editor.tsx`, `src/ui/App.tsx`.

## Core logic: `src/core/search.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export interface Range { from: number; to: number }                      // offsets in the original text (UTF-16, like CodeMirror)
export interface Snippet { text: string; from: number; to: number; line: number } // from/to: the match inside `text`; line counts from 1
export interface PageText { path: string; text: string }
export interface SearchResult {
  path: string;
  titleMatch: boolean;   // the page's own name matches (not its parents)
  matchCount: number;    // matches in the text
  matches: Range[];      // all of them, in order
  snippets: Snippet[];   // for the first 3 matches
}

/** Every match of the trimmed query as one phrase, compared with foldText, without overlaps. Blank query: []. */
export function findMatches(text: string, query: string): Range[];
/** The match's line, cut to about 80 characters around the match with "…" where it was cut. */
export function makeSnippet(text: string, match: Range): Snippet;
/** Pages whose name or text matches: title matches first, then in the order given. Blank query: []. */
export function searchPages(pages: PageText[], query: string): SearchResult[];
```
Hint: fold the text one character (code point) at a time and keep, for each folded character, where it came from; that keeps positions right with accents, decomposed text and emoji.

## Where the text comes from
- When the search panel opens, read every page with `PageStore.read` (tree order) and keep the texts in memory while the panel is open. Use the editor's current text for the open page. Reading the sample tree must feel instant; with 300 pages a search must take under 500 ms (state the timing you measured with generated pages in the pull request).
- Search as the user types, at most every 150 ms. Show at most 100 pages.
- When the panel closes, drop the texts.

## Screen spec (Windows, wide layout)
```
┌──────────────────────┬──────────────────────────────────────────
│ [hoa_____________] × │ Work › Week 2          2 of 5  ↑  ↓  ×
│ 3 pages              │
│ Hòa Bình             │   ... text with [hòa] highlighted ...
│ home          4      │
│  Hòa said hi         │
│  and hoa again       │
│  hoa                 │
│ Week 2   Work   1    │
│  … met Hoa at …      │
└──────────────────────┴──────────────────────────────────────────
```
- **Ctrl+Shift+F** anywhere opens the search panel in place of the tree (the sidebar), with the box focused; if it is open, it focuses the box and selects its text. Esc in the box or "×" closes the panel and shows the tree again.
- Results: page name (and parent label in `--text-muted` if any), the match count on the right when it's above 0, then up to 3 snippets in `--text-size-small` with the match in bold. "3 pages" above the list; "No results." when empty.
- Click a page name: open the page (first match selected if there is one). Click a snippet: open the page at that match. ↓ from the box moves into the results; ↑/↓ move, Enter opens.
- **In the editor:** all matches of the query on the open page are highlighted (use `--accent` at low opacity, or add a `--match` colour to `theme.css` and say so in the pull request), the current one stronger and selected, scrolled into view. A small bar at the top right of the page shows "2 of 5", ↑ / ↓ buttons and ×. **F3 / Shift+F3** (and Enter / Shift+Enter while the bar has focus) go to the next / previous match, wrapping. × or Esc (when the editor has focus) removes the highlights and the bar. Editing the text recomputes the matches.
- Highlights only for the page opened from search; opening another page another way clears them.
- Opening a page: flush the autosave first, like the switcher.

## Screen spec (phone, narrow layout)
- In the "Go to page" screen (task 012), with a query typed, add a last row: **Search text for "hoa"**. It opens a full-screen search results screen (back button, the box in the top bar, the same results with `--row-height-touch` rows).
- Choosing a result opens the page screen at the match with the same bar (↑ ↓ ×) under the top bar. Back returns to the results.

## Screenshots
Sample tree from task 006; add the word "hòa" in two pages first.
- Windows: `windows-search.png` (panel with results for "hoa"), `windows-match.png` (page open at the 2nd match with the bar).
- Android emulator: `android-search.png` (results screen).
- Check, no screenshot: the timing with 300 generated pages (in a throwaway folder, not the sample tree).

## Tests
- `tests/search.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Find and replace inside one page (task 024), search history, regular expressions, whole-word or match-case options, a persistent index.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/013/` and the timing in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
