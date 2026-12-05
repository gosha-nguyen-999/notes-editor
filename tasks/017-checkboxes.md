# Task 017: Checkboxes

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
`- [ ]` items show a real checkbox that ticks with a click or Ctrl+Enter; ticked items are struck through (not hidden). The file keeps plain `[ ]` / `[x]`. Task 016 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Checkboxes**), "Shortcuts" (Ctrl+Enter overrides CodeMirror's insert blank line).
- `src/editor/lists.ts` (`parseListItem`, `TextState`), `src/editor/md-style.ts`, `src/ui/Editor.tsx`.

## Core logic: `src/editor/checkboxes.ts`
The tests rely on these exact names:
```ts
import type { EditorState } from "@codemirror/state";
import type { TextState } from "./lists";

export interface Checkbox {
  from: number; to: number;          // the "[ ]" / "[x]" / "[X]"
  checked: boolean;
  textFrom: number; textTo: number;  // the item's text (to the end of the line); may be empty
}
/** Every list item with a box (parseListItem), except inside fenced or indented code blocks (syntax tree). */
export function findCheckboxes(state: EditorState): Checkbox[];

/** Lines touched by the selection that have a box: if any is unticked, tick them all ("[x]"), else untick them all.
 *  Selection unchanged. null if no such line. */
export function toggleCheckboxes(s: TextState): TextState | null;
```

## In the editor
- A `ViewPlugin` (visible ranges only, like 015) that replaces each box with a widget: a real `<input type="checkbox">` (or a styled element) sized to the text, with `--accent` when ticked. Clicking it toggles that item (one change, one undo step) without moving the cursor or opening the Android keyboard. The widget must not be focusable by Tab.
- The cursor can still move through and select the `[ ]` text: arrow keys step over the widget as one unit; Backspace right after it behaves as in task 016.
- A ticked item's text (`textFrom`–`textTo`) gets `md-done`: `line-through` and `--text-muted`. Its children are not struck.
- **Ctrl+Enter**: `toggleCheckboxes` on the main selection; if it returns null, do nothing (don't insert a line).
- Dispatch changes as minimal edits, as in task 016.

## Screenshots
- Windows: `windows-checkboxes.png` (a nested checklist with some ticked items).
- Android emulator: `android-checkboxes.png`.
- Check, no screenshot: click a box with the cursor elsewhere (cursor doesn't move, Ctrl+Z unticks); Ctrl+Enter on a 3-line selection; on Android, tapping a box doesn't open the keyboard.

## Tests
- `tests/checkboxes.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Turning a line into a checkbox item (task 018's Ctrl+Shift+9), hiding ticked items, counting done items.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/017/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
