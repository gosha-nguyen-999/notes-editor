# Task 024: Find and replace in a page

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Ctrl+F finds text in the open page and Ctrl+H also replaces it, in the same bar that search results use (task 013). Matching works like Search (capitals and Vietnamese accents ignored), with **Match case** and **Whole word** options. Task 023 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Navigation and search" (accent-free matching), "Shortcuts" (Ctrl+F / Ctrl+H; F3 / Shift+F3).
- `src/core/search.ts` (`findMatches`), `src/ui/PageView.tsx` (the match bar), `src/ui/Editor.tsx` (match highlights, unfolding and peeking for a match).

## Core logic: `src/editor/find-replace.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
import type { Range } from "../core/search";

export interface FindOptions { matchCase: boolean; wholeWord: boolean }
/** Matches of the trimmed query, without overlaps. Default: like findMatches (accents and capitals ignored).
 *  matchCase: exact compare after NFC. wholeWord: no letter, digit, combining mark or "_" right before or after. */
export function findInText(text: string, query: string, opts: FindOptions): Range[];
/** Index of the first match starting at or after pos, else 0; -1 when there are none. */
export function matchIndexFrom(matches: Range[], pos: number): number;
/** index + dir with wrapping; -1 when count is 0. */
export function stepIndex(count: number, index: number, dir: 1 | -1): number;
export function replaceOne(text: string, match: Range, replacement: string): { doc: string; next: number };
/** The replacement is literal ($1 stays $1). */
export function replaceAll(text: string, matches: Range[], replacement: string): { doc: string; count: number };
```

## The find bar
- **Ctrl+F**: the match bar becomes a find bar with a text field (filled with the selection when it's on one line, all selected), the count ("3 of 12", "No matches"), Previous / Next, two small toggle buttons **Aa** (Match case) and **W** (Whole word), and Close. It replaces search's match bar if one is showing.
- **Ctrl+H**: the same, plus a second row with a Replace field, **Replace** and **Replace all**.
- Matches update as you type (highlights as in task 013, current one stronger). The first current match is the first at or after the cursor. Enter / F3 = next, Shift+Enter / Shift+F3 = previous; the editor scrolls to the current match and unfolds or peeks it open (reuse what search does).
- **Replace**: replaces the current match (only if the selection is exactly on it; otherwise it just selects it first), then moves to the next match after it. **Replace all**: one change, one undo step; a toast says "Replaced 12".
- Matches inside hidden toggle markup (the `<details>`, `<summary>`, `</summary>` and `</details>` tags) are skipped, so finding never lands on hidden text and Replace all can't break a toggle.
- **Esc** or Close: closes the bar, keeps the cursor on the current match, focus back in the editor. Options stay as set until the app closes.
- Performance: on a 10,000-line page, typing in the field stays smooth (debounce the search by about 100 ms when the page has more than 2,000 lines).
- **Phone**: a "Find in page" item in the page's ⋯ menu opens the same bar (both rows, at the top above the page); the keyboard goes to the field.

## Screenshots
- Windows: `windows-find.png` (Ctrl+F with several matches, one current, accented and unaccented both found), `windows-replace.png` (Ctrl+H).
- Android emulator: `android-find.png`.
- Check, no screenshot: Replace all then Ctrl+Z restores the page in one step; a match inside a folded heading and inside a closed toggle is shown when it becomes current.

## Tests
- `tests/find-replace.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Regular expressions, replace across all pages, preserving the case of replaced text.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/024/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
