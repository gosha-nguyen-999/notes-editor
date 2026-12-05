# Task 020: Toggle blocks, part 1 (show and peek)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Toggle blocks stored as `<details><summary>Title</summary> … </details>` show as a "▶ Title" line in the editor instead of raw HTML. Clicking ▶ opens or closes it on screen ("peeking"); that never changes the file and is remembered on this device. Creating, removing and changing the default state come in task 021. Task 019 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Toggle blocks**: storage, default state, **Peeking**), "Security" (only `<details>` / `<summary>` are treated as HTML; all other HTML stays plain text).
- `src/editor/folding.ts`, `src/core/fold-state.ts` (peeks reuse it), `src/ui/Editor.tsx`, `src/ui/App.tsx`.

## Core logic: `src/editor/toggles.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export interface Toggle {
  detailsLine: number;  // the <details> or <details open> line (lines count from 1)
  summaryLine: number;  // the <summary>…</summary> line: the next non-blank line
  closeLine: number;    // the matching </details> line
  title: string;        // the summary text, with &amp; &lt; &gt; &quot; decoded
  defaultOpen: boolean; // <details open>
  depth: number;        // 0 at the top
  parent: number | null; // index of the enclosing toggle in the result
}
/** Toggles in document order. Tags must be alone on their line (spaces allowed); none inside fenced code.
 *  A toggle without a summary line, or never closed, is ignored (see the tests for how nesting is matched). */
export function findToggles(doc: string): Toggle[];
export function decodeTitle(s: string): string;
/** `peeked` means the user flipped it on this device. */
export function isOpen(t: Toggle, peeked: boolean): boolean;
```

## How it looks
```
▶ Ideas                      ← closed: one line; the content and all tags are hidden
▼ Ideas                      ← open: the title line, then the content
    - one                    ← content with a light left guide (1 px --border), indented a little per depth
```
- The `<details>` line, the blank lines before the summary, and the `</details>` line are hidden in both states; the summary line shows "▶" / "▼" (in `--text-muted`) and the title styled as markdown would be (bold title stays bold), in weight 600.
- **Click the arrow** (or the title on the phone): flip open / closed. On Windows, clicking the title text places the cursor there instead.
- The raw tags are never shown in v1 (editing them by hand happens outside the app); the cursor moves over hidden lines as one step. Typing on the title line edits the title inside `<summary>`; Enter at the end of the title line starts a new line inside the toggle (open it first if closed).
- Search (task 013) into a closed toggle opens it on screen (as a peek).
- Use a `StateField` with block replace decorations (multi-line replacing needs a StateField, not a ViewPlugin). Folding (task 019) should not offer a fold arrow on toggle lines.

## Remembering peeks
- A second `FoldState` file, `peeks.json` (same store class, other file name). Keys are made with `makeFoldKeys` from the **summary lines** of the toggles whose state differs from the file's default; resolved with `resolveFoldKeys` when a page opens.
- Same save timing and rename / trash / prune handling as folds.
- A new device has no peeks, so it starts from the file's defaults.

## Screenshots
Add to the sample tree for the screenshots only (don't commit it):
```
# Trip
<details>
<summary>Packing **list**</summary>

- passport
- charger

</details>

<details open>
<summary>Day 1</summary>

Arrive, check in.

<details>
<summary>Food ideas</summary>

Phở near the hotel.

</details>

</details>
```
- Windows: `windows-toggles.png` (first closed, second open with the nested one closed). Android emulator: `android-toggles.png`.
- Check, no screenshot: open the first toggle, restart: it's still open and the file is unchanged (`git diff` or a file hash before and after).

## Tests
- `tests/toggles.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Wrapping a selection, removing a toggle, changing the default (task 021), showing other HTML, drag and drop.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/020/` and the check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
