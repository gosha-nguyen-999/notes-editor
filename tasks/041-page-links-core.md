# Task 041: `[[Page links]]` core, rename/move updates, Copy link, and duplicate options

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the core `[[Page links]]` storage and rewriting layer: keep `[[…]]` links accurate across all notes on rename and move, add **Copy link** to the note menu, and ask whether to include sub-pages (converting internal subtree links when included) when duplicating a page that has children. Editor styling, `[[` autocomplete, click popup and formatted-copy support come in task 042. Task 040 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", features 1 and 2 (and the 7 Dec change-log entry on page links and duplicate).
- `src/core/pages.ts` (`rename`, `move`, `duplicate`), `src/core/page-paths.ts` (`countSubPages`, `isSameOrInside`), `src/editor/toggles.ts` (`computeFencedLines` for fenced code rules).
- `src/ui/RowMenu.tsx`, `src/ui/ConfirmDialog.tsx`, `src/ui/App.tsx` (`handleDuplicate`, `startDelete`, `handleMove`, `handleSubmitNameEdit`).

## Core logic

Pure TypeScript in `src/core/page-links.ts` (no `@codemirror` or DOM imports). The tests rely on these exact names:
```ts
export interface PageLink {
  from: number;
  to: number;
  target: string;        // NFC-normalised page path: segments trimmed and joined with "/", e.g. "Work/Week 2"
  label: string | null;  // custom label after the first "|" (NFC, trimmed), or null if no "|" or blank after "|"
  displayText: string;   // label if non-null, otherwise the last "/" segment of target
}

/** All valid `[[target]]` and `[[target|label]]` links in `text`, sorted by `from`. */
export function findPageLinks(text: string): PageLink[];

/** Formats a page link: `[[target]]`, or `[[target|label]]` when `label` is non-empty after trimming (both NFC). */
export function formatPageLink(target: string, label?: string | null): string;

/** Text left behind when removing a link: `link.displayText`. */
export function unwrapPageLink(link: PageLink): string;

/** Rewrites every page link in `text` whose target is `fromPath` or inside `fromPath` (matched segment-by-segment,
 *  NFC and case-insensitively) so that prefix becomes `toPath`, keeping any custom `|label` intact. */
export function remapPageLinks(text: string, fromPath: string, toPath: string): string;
```

Rules for `findPageLinks` and `remapPageLinks` (see `tests/page-links.test.ts` for exact cases):
- **Skipped regions:** ignore `[[…]]` inside fenced code blocks (` ``` ` or `~~~`, up to 3 leading spaces, CommonMark closing rules) and inside inline backtick code spans on a line (`` `…` ``, ``` ``…`` ```, matching equal-length backtick runs). Do **not** skip indented list lines (`    - [[Work/Week 2]]` must still match).
- **Escapes and embeds:** ignore `\ ` escapes (`\[[Page]]` is escaped, whereas `\\[[Page]]` is a literal backslash followed by a valid link) and ignore `![[…]]` (an unescaped `!` immediately before `[[`).
- **Single-line, no nested brackets:** a link cannot cross a `\n` or `\r`, and cannot contain `[` or `]` inside `[[…]]`. If an unclosed `[[` appears earlier on a line (`[[unclosed and [[Work/Week 2]]`), the later valid `[[Work/Week 2]]` must still be found.
- **Target and label normalisation:** split the inside of `[[…]]` on the **first** `|`.
  - Normalise the target part to NFC, trim outer whitespace, split on `/`, and trim whitespace around each segment. If the target is empty or any `/` segment is empty (`[[]]`, `[[   ]]`, `[[/Work]]`, `[[Work/]]`, `[[Work//Week 2]]`, `[[|Label]]`), skip it as invalid.
  - If `|` was present, normalise the part after the first `|` to NFC and trim outer whitespace; if non-empty, that is `label` (even if it contains another `|`), otherwise `label` is `null`.
  - `displayText` is `label` when `label !== null`, else the last segment of `target`.
- **`remapPageLinks`:** if `fromPath` or `toPath` is empty, return `text` unchanged. Compare `link.target` segments against `fromPath.normalize("NFC")` segments case-insensitively (`toLowerCase()`), whole segments only (`"Workshop"` is not inside `"Work"`). Replace the matched prefix segments with `toPath.normalize("NFC")`, keep any deeper child segments from `link.target` as written, and format with `formatPageLink(newTarget, link.label)`. Leave everything outside matched `PageLink` spans byte-for-byte untouched.

`PageStore` updates in `src/core/pages.ts`:
```ts
async duplicate(path: string, options?: { includeSubPages?: boolean }): Promise<string>;
```
- **`rename(path, newTitle)` and `move(path, newParent)`:** after moving/renaming the files on disk, walk every page in `listTree()` with `hasFile === true` (including the renamed/moved pages themselves), read its text, apply `remapPageLinks(text, path, newPath)`, and call `writeText` **only** on pages whose text actually changed.
- **`duplicate(path, options)`:**
  - `options?.includeSubPages` defaults to `true` (keeping all task 039 tests passing).
  - When `includeSubPages` is `true`: copies the page and all sub-pages as in task 039, and transforms every copied page's text with `remapPageLinks(text, path, destRoot)` before writing, so internal subtree links point to the new copies while external links stay pointing to the originals.
  - When `includeSubPages` is `false`: copies **only** the root page to `destRoot.md` (empty `""` if folder-only), without copying sub-pages and without rewriting `[[links]]`.

## Rules and screen spec
- **Copy link** in `src/ui/RowMenu.tsx`:
  - Add **Copy link** between **Duplicate** and **Copy as formatted text** in both the wide popup and the phone bottom sheet.
  - Clicking **Copy link** closes the menu, copies `formatPageLink(path)` with `copyText` (`src/platform/index.ts`), and shows `showNoticeToast("Copied link.")` (or `showNoticeToast("Couldn't copy to the clipboard.")` on failure).
- **Duplicate dialog when a page has sub-pages** (`countSubPages(tree, path) > 0`):
  - **0 sub-pages:** duplicates immediately in one click (`store.duplicate(path)`), no dialog.
  - **1+ sub-pages:** open `ConfirmDialog` (extend `ConfirmDialog` so the confirm button can use primary accent styling instead of danger red, and the secondary action button uses neutral `dialog-btn` styling when needed):
    ```
    Duplicate "Work"?
    Include its 2 sub-pages?                      ("Include its 1 sub-page?")
                    [Cancel]  [This page only]  [With 2 sub-pages]
    ```
    Enter confirms **With N sub-pages** (`store.duplicate(path, { includeSubPages: true })`); clicking **This page only** runs `store.duplicate(path, { includeSubPages: false })`; Esc cancels.
- **Keep the open editor fresh after `rename` or `move`:** if a page is open (`openPath !== null`) when `rename` or `move` finishes, re-read that open page from `PageStore`; if its text on disk changed (because `remapPageLinks` updated a link inside the open page), update the editor's loaded text (preserving the current cursor/scroll place) so autosave cannot overwrite the updated link with stale editor text.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-menu.png` (row menu showing **Copy link** between **Duplicate** and **Copy as formatted text**), `windows-copied-link.png` (after clicking **Copy link**, showing `"Copied link."` toast), and `windows-duplicate-dialog.png` (clicking **Duplicate** on `Work`, showing the `Duplicate "Work"?` dialog with **Cancel**, **This page only**, and **With 2 sub-pages**).
- Android emulator: `android-menu.png` (long-press bottom sheet with **Copy link**) and `android-duplicate-dialog.png` (duplicate dialog on `Work`).
- Check, no screenshot: put `See [[Work/Week 2]]` in `home`, keep `home` open, rename `Work/Week 2` to `Week 3` from the sidebar, and verify `home` immediately updates to `See [[Work/Week 3]]` in the open editor.

## Tests
- `tests/page-links.test.ts`. Make it pass. Don't edit it.
- All other tests (including `tests/duplicate.test.ts` and `tests/pages.test.ts`) must still pass.

## Out of scope
- Rendering `[[Work/Week 2]]` as `Week 2` in CodeMirror, typing `[[` autocomplete, click popup (**Open**/**Create page** · **Edit** · **Remove link**), `Ctrl+click`, and `markdownToFormatted` handling of `[[…]]` (all in task 042).
- Updating `[[links]]` when deleting to trash or restoring from trash.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/041/` and the live rename check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
