# Task 019: Folding

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fold a heading's section or a list item's children, from a small arrow beside the line or with the keyboard. Folds are remembered per device, per page, also after a restart. Task 018 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Folding** by heading and by list item, remembered per device), "Shortcuts" (built-in fold keys), "Settings" (fold state is device-only).
- `src/core/device-state.ts` (same pattern: parse, store, remap, forget, prune), `src/platform/index.ts` (`deviceFileSystem`), `src/editor/lists.ts`, `src/ui/Editor.tsx`, `src/ui/App.tsx`.

## Core logic
Pure TypeScript. The tests rely on these exact names.

`src/editor/folding.ts`:
```ts
import type { FoldKey } from "../core/fold-state";
export interface Range { from: number; to: number }
/** Heading (ATX, outside fenced code): from the end of its line to the end of its section (before the next heading
 *  of the same or a higher level), without trailing blank lines. null if the section is empty or the line isn't a heading. */
export function headingFoldRange(doc: string, line: number): Range | null;   // line counts from 1
/** List item: from the end of its line to the end of its last child (following non-blank lines indented deeper). null without children. */
export function listFoldRange(doc: string, line: number): Range | null;
export function foldRangeAt(doc: string, line: number): Range | null;       // heading first, then list item
export const NEAR = 50;
export function makeFoldKeys(doc: string, lines: number[]): FoldKey[];      // sorted, unique, in range
/** Lines to fold again: the same line if its text still matches, else the nearest line with that text within NEAR lines (earlier on a tie). */
export function resolveFoldKeys(doc: string, keys: FoldKey[]): number[];
```

`src/core/fold-state.ts` (stored in `folds.json` in the device folder, like `device-state.json`):
```ts
export const MAX_FOLD_PAGES = 200;
export interface FoldKey { line: number; text: string }
export interface FoldState { version: 1; pages: { path: string; keys: FoldKey[] }[] } // most recent first
export function emptyFoldState(): FoldState;
export function parseFoldState(text: string | null): FoldState;  // never throws; drops bad entries
export function serializeFoldState(s: FoldState): string;
export function setPageFolds(s: FoldState, path: string, keys: FoldKey[]): FoldState; // first; [] removes the page
export function foldsOf(s: FoldState, path: string): FoldKey[];
export function remapFolds(s: FoldState, from: string, to: string): FoldState;
export function forgetFolds(s: FoldState, path: string): FoldState;
export function pruneFolds(s: FoldState, tree: TreeNode[]): FoldState;
export class FoldStateStore { constructor(fs: FileSystem, file?: string); load(): Promise<FoldState>; save(s: FoldState): Promise<void>; }
```
Task 020 will store toggle peeks the same way, so keep this module general.

## In the editor
- A `foldService` that returns `foldRangeAt` for the line (convert to CodeMirror positions), and `codeFolding()` with a placeholder "…" in `--text-muted` on a light `--bg-code` background; clicking it unfolds.
- **Fold arrows** in a narrow gutter on the left: ▸ when folded, ▾ when foldable, shown on hover of that line (always shown when folded), `--text-muted`. On the phone they are always shown, with a touch target of at least 32 px tall. Use `foldGutter` with custom markers if it fits.
- **Keys** (CodeMirror's `foldKeymap`): Ctrl+Shift+[ fold, Ctrl+Shift+] unfold, Ctrl+Alt+[ fold all, Ctrl+Alt+] unfold all.
- Folding never changes the file. The cursor isn't left inside folded text (CodeMirror handles this).
- Search (task 013) jumping to a match inside a fold unfolds it.

## Remembering folds
- When folds change: `makeFoldKeys` with the first line of each folded range, `setPageFolds`, save (debounced 1 s, and on close / going to the background, like device state; errors ignored).
- When a page opens (including at start-up): `resolveFoldKeys` on its text and fold those lines (only lines where `foldRangeAt` still gives a range), before restoring the cursor and scroll.
- Rename / move → `remapFolds`; trash → `forgetFolds`; start-up → `pruneFolds`.

## Screenshots
- Windows: `windows-folds.png` (a page with one heading folded and one list item folded, hovering another foldable line).
- Android emulator: `android-folds.png`.
- Check, no screenshot: fold two places, restart the app: the same places are folded. Add three lines at the top of the page in another program (Windows) and focus the app: the folds follow their lines.

## Tests
- `tests/folding.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Toggle blocks (tasks 020–021), folding by indentation of plain text, syncing folds between devices.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/019/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
