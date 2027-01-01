# Task 080: Notion-Style `[] ` Checkbox Shortcut & Unbreakable Checkbox Prefix

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fix two checkbox UX pain points so checklists feel as smooth as Notion on Windows, Android, and Web:
1. **Notion-style `[] ` shortcut:** Typing `[]` + Space (or `[ ]` + Space, `[x]` + Space, `- []` + Space, `1. []` + Space) at the start of a line (with optional indentation, outside code blocks) immediately converts into a real checkbox (`- [ ] `, `- [x] `, or `1. [ ] `).
2. **Unbreakable checkbox prefix:** Clicking, arrowing, or typing anywhere next to or just before a checkbox widget (including the space right after `]`, or on a bare `- [ ]` without a trailing space) must **never** break the checkbox back into raw `- [ ]a` / `a- [ ]` text.

Keep `checkboxWidgetRange()`, `findCheckboxes()`, and `toggleCheckboxes()` 100% backwards-compatible with existing tests.

## Read first
- `src/editor/checkboxes.ts` (`checkboxWidgetRange`, `checkboxExtension`).
- `src/editor/lists.ts` (`parseListItem`, `listBackspace`).
- `src/editor/list-keymap.ts` and `src/editor/line-nav.ts`.
- `tests/checkboxes.test.ts` and `tests/editor-polish.test.ts`.
- `AGENTS.md` (zero new dependencies; never edit `tests/`).

## Steps

### 1. Export pure checkbox helpers in `src/editor/checkboxes.ts`
Export:
```ts
export interface CheckboxEditResult {
  from: number;
  to: number;
  insert: string;
  cursor: number;
}
```
1. **`checkboxShortcutChange(lineFrom: number, lineText: string, from: number, to: number, insertedText: string): CheckboxEditResult | null`**
   - Only activates when `from === to` and `insertedText === " "` (and `from >= lineFrom && from <= lineFrom + lineText.length`).
   - Let `before = lineText.slice(0, from - lineFrom)`.
   - Case 1: `/^([ \t]*)\[\]$/` → replaces `[lineFrom + indent.length, from]` with `"- [ ] "` (`cursor = lineFrom + indent.length + 6`). Works whether the rest of the line is empty or already has text!
   - Case 2: `/^([ \t]*)\[([ xX])\]$/` → replaces `[lineFrom + indent.length, from]` with `"- [ ] "` (if space) or `"- [x] "` (if `x`/`X`), `cursor = lineFrom + indent.length + 6`.
   - Case 3: `/^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[\]$/` → replaces `[from - 2, from]` with `"[ ] "` (`cursor = from + 2`), turning `- [] ` → `- [ ] ` and `1. [] ` → `1. [ ] `.
   - Otherwise returns `null`.

2. **`checkboxSafeInputChange(lineFrom: number, lineText: string, from: number, to: number, insertedText: string): CheckboxEditResult | null`**
   - Protects any valid checkbox line (`parseListItem(lineText)?.checkbox !== null`) when typing normal text near or before the checkbox prefix:
   - Only activates when `from === to`, `insertedText.length > 0`, `!insertedText.includes("\n")`, and `from >= lineFrom && from <= lineFrom + item.contentStart`.
   - Let `contentAbs = lineFrom + item.contentStart`, and `boxEndAbs = lineFrom + item.indent + item.marker.length + 1 + 3` (position immediately after `]`).
   - **If `contentAbs === boxEndAbs` (bare `- [ ]` with no trailing space yet):**
     - If `insertedText.startsWith(" ")`: insert `insertedText` at `contentAbs` (`cursor = contentAbs + insertedText.length`).
     - Otherwise: insert `" " + insertedText` at `contentAbs` (`cursor = contentAbs + 1 + insertedText.length`) so typing `"a"` on `- [ ]` produces `"- [ ] a"` instead of broken `"- [ ]a"`!
   - **Else if `from < contentAbs` (cursor before checkbox, inside prefix, or between `]` and the trailing space):**
     - Redirect the insertion to `contentAbs`: `{ from: contentAbs, to: contentAbs, insert: insertedText, cursor: contentAbs + insertedText.length }` so typing `"a"` near `- [ ] task` produces `"- [ ] atask"` instead of breaking the checkbox!
   - **Else (`from === contentAbs` and trailing space already exists):** return `null` (normal editing at task text start).

3. **`checkboxAtomicRange(lineFrom: number, lineText: string): { from: number; to: number } | null`**
   - For a checkbox line (`parseListItem(lineText)?.checkbox !== null`):
     - Let `widget = checkboxWidgetRange(lineFrom, lineText)` (returns `null` if not a checkbox).
     - Return `{ from: widget.from, to: lineFrom + item.contentStart }` — covering the checkbox widget **plus** its required trailing space (`- [ ] ` for bullet checkboxes, `[ ] ` for numbered checkboxes).

### 2. Wire `atomicRanges`, `inputHandler`, and safe `Delete` in `checkboxExtension()` (`src/editor/checkboxes.ts`)
- Helper `isCodeLine(state: EditorState, pos: number): boolean` checking `syntaxTree(state)` for `FencedCode` / `CodeBlock` (so code blocks are completely untouched!).
- **`EditorView.atomicRanges`:** Build a `RangeSet` from `checkboxAtomicRange(line.from, line.text)` for every visible checkbox line outside code blocks (updated alongside the decoration plugin). This keeps cursor movement and pointer clicks from landing between `]` and ` ` or inside `- [ ]`.
- **`EditorView.inputHandler`:** When `!view.composing` and `!isCodeLine(view.state, from)`:
  1. Check `checkboxShortcutChange(line.from, line.text, from, to, text)` → if matched, dispatch `{ changes: { from: r.from, to: r.to, insert: r.insert }, selection: { anchor: r.cursor }, userEvent: "input", annotations: isolateHistory.of("full") }` and return `true`.
  2. Check `checkboxSafeInputChange(line.from, line.text, from, to, text)` → if matched, dispatch `{ changes: { from: r.from, to: r.to, insert: r.insert }, selection: { anchor: r.cursor }, userEvent: "input" }` and return `true`.
- **Safe `Delete` / `Backspace` inside prefix (`Prec.high` keymap):**
  - If the selection is collapsed on a checkbox line (outside code blocks) with `pos >= line.from && pos < line.from + item.contentStart`:
    - Pressing `Delete` (or `Backspace` when `pos > line.from`) cleanly removes `[line.from + item.indent, line.from + item.contentStart]` (turning `- [ ] task` → `task` cleanly, matching `listBackspace`, instead of deleting one character like `-` or `]` and leaving broken `[ ]` text!).

## Screenshots
Save in `tasks/screenshots/080/`:
1. `01-checkbox-shortcut-and-edit.png` — Live editor showing checkboxes created via `[] ` and edited right next to the checkbox without breaking into raw `[]`.

## Tests
`tests/checkbox-shortcut-and-guard.test.ts` covers:
- `checkboxShortcutChange`: `[] `, indented `  [] ` / `\t[] `, `[ ] `, `[x] `, `[X] `, `- [] `, `1. [] `, `[] ` inserted before existing text on the line, and non-triggers (mid-sentence `foo [] `, non-space input).
- `checkboxSafeInputChange`: typing at col 0 before `- [ ] task`, typing between `]` and ` ` (`pos 5`), typing inside indent before checkbox, typing on bare `- [ ]` without trailing space, typing a space on bare `- [ ]`, normal typing at `contentStart` (`null`), and non-checkbox lines (`null`).
- `checkboxAtomicRange`: includes trailing space for bullet (`- [ ] task` → `0..6`), indented (`  - [x] task` → `2..8`), and numbered (`1. [ ] task` → `3..7`) checkboxes; returns `null` for non-checkbox lines.
- `checkboxExtension()` wiring checks (`atomicRanges`, `inputHandler`, `checkboxShortcutChange`, `checkboxSafeInputChange`).

Run:
- `npx vitest run tests/checkbox-shortcut-and-guard.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Changing `checkboxWidgetRange()`'s existing return coordinates (must remain backwards-compatible with `tests/editor-polish.test.ts`).
- Any new npm or Cargo dependencies.

## Done when
- [x] `checkboxShortcutChange`, `checkboxSafeInputChange`, and `checkboxAtomicRange` are exported from `src/editor/checkboxes.ts`.
- [x] `checkboxExtension()` wires `atomicRanges`, `inputHandler` (for both `[] ` shortcut and typing guard, skipping code blocks), and safe `Delete`/`Backspace` inside checkbox prefixes.
- [x] Screenshot saved in `tasks/screenshots/080/`.
- [x] `tests/checkbox-shortcut-and-guard.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
