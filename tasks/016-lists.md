# Task 016: List editing

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Bullets, numbered lists and checkboxes behave like a notes app: Enter continues the list, Tab / Shift+Tab indent and outdent an item with its children, Backspace right after the marker steps out. Task 015 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (lists mixed in any combination, Tab / Shift+Tab, Enter continues, **no indented plain text**), "Shortcuts" (Ctrl+Shift+7 / 8 / 9 come in task 018).
- `src/editor/md-style.ts`, `src/ui/Editor.tsx`.

## Core logic: `src/editor/lists.ts`
Pure TypeScript on plain text (no CodeMirror imports needed). The tests rely on these exact names:
```ts
export interface TextState { doc: string; from: number; to: number } // selection, from <= to
export interface ListItem {
  indent: number;           // leading spaces
  marker: string;           // "-", "*", "+", "3." or "3)"
  checkbox: string | null;  // "[ ]", "[x]" or "[X]"
  contentStart: number;     // column where the text starts (after the marker, the space, and the checkbox and its space)
  number: number | null;
  delim: string | null;     // "." or ")"
}
export function parseListItem(line: string): ListItem | null;

// Each returns the new state, or null when it doesn't apply (the editor then does its default).
export function listEnter(s: TextState, unit: string): TextState | null;
export function listIndent(s: TextState, unit: string): TextState | null;   // Tab
export function listOutdent(s: TextState, unit: string): TextState | null;  // Shift+Tab
export function listBackspace(s: TextState, unit: string): TextState | null;
```
`unit` is the indent, two spaces for now (task 026 makes it a setting).

Rules (the tests show each one):
- **Enter** (empty selection, cursor at or after the item's text start): split the line and start a new item with the same indent and marker; numbers go up by one; a checkbox item starts a new `[ ]`. On an item with no text: a nested item outdents, a top-level item loses its marker (the list ends).
- **Tab**: indents the selected items and their children (following lines indented deeper than the last selected line) by one unit. Only if the line above the first one is a list item at the same or a deeper indent (an item can be at most one level below the item above). Plain text never gets indented.
- **Shift+Tab**: outdents the selected items and their children by one unit; nothing at the top level.
- **Backspace** right at the text start of an item: nested → outdent; top level → remove the marker and checkbox.
- **Numbering**: after Enter, Tab or Shift+Tab, renumber the numbered runs the edit touched (consecutive numbered items at one indent, children between them allowed; a blank line or another kind of line ends a run). A run keeps its first number, except that an item moved by Tab / Shift+Tab that becomes the first of a run starts at 1. Don't renumber lists the edit didn't touch.
- Positions: the selection stays on the same text after an edit.

## In the editor
- A keymap with high precedence: Enter, Tab, Shift+Tab, Backspace call these functions on the main selection (`indentUnit`-free: pass "  "); when one returns a state, dispatch it as **one** change (one undo step) with the new selection. When it returns null, Enter and Backspace do their default; Tab and Shift+Tab do nothing, but still stop the browser from moving focus out of the editor.
- Turn the returned `doc` into a minimal change (the common prefix and suffix with the current text) rather than replacing the whole document, so undo, the cursor and decorations behave.
- On Android, Enter and Backspace come through the keyboard (IME). Make Enter continue lists there too (e.g. an input handler for inserted newlines) and check Backspace on an item. Gboard Telex typing must stay as it is.
- List markers and checkboxes keep their plain look (task 017 styles checkboxes).

## Screenshots
None. Describe in the pull request, on Windows and the Android emulator: typing a 3-level list with Enter and Tab, Shift+Tab to come back, Enter on an empty item to end the list, a numbered list renumbering after Enter and Tab, and Ctrl+Z undoing each step in one go.

## Tests
- `tests/lists.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Shortcuts to turn lines into lists (task 018), ticking checkboxes (task 017), moving items with Alt+↑/↓ (task 018), the Android toolbar (task 025), an indent setting (task 026).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks above described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
