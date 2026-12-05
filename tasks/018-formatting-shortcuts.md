# Task 018: Formatting shortcuts

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Keyboard shortcuts for bold, italic, strikethrough, headings, list kinds and today's date, and Alt+↑/↓ to move a list item with its children. Task 017 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Shortcuts" (the table and the overridden defaults), "Editing" (**Move a list item with its children**, **Insert today's date**).
- `src/editor/lists.ts` (`TextState`, `parseListItem`), `src/editor/list-keymap.ts` (`minimalChange`, how changes are dispatched), `src/ui/Editor.tsx`.

## Core logic: `src/editor/format.ts`
Pure TypeScript on plain text. The tests rely on these exact names:
```ts
import type { TextState } from "./lists";

/** Bold "**", italic "*", strikethrough "~~". See the rules below. null for a selection over several lines. */
export function toggleInline(s: TextState, mark: "**" | "*" | "~~"): TextState | null;
/** 1–3: make each selected line (not list items) that heading level; 0: normal text. */
export function setHeading(s: TextState, level: 0 | 1 | 2 | 3): TextState;
export type ListType = "bullet" | "number" | "check";
/** Turn each selected non-blank line into that kind of item, or back into plain text if all already are. */
export function setListType(s: TextState, type: ListType): TextState;
export function formatDate(d: Date): string;               // local date, "YYYY-MM-DD"
export function insertDate(s: TextState, d: Date): TextState;
/** Swap the item (with its children) under the cursor with its previous / next sibling.
 *  On a list item it always returns a state (unchanged at the start or end of its list); null on other lines. */
export function moveItem(s: TextState, dir: -1 | 1): TextState | null;
```
Rules (the tests show each one):
- **toggleInline**: with a selection, spaces at its edges stay outside the marks. If the selected text is already wrapped (marks just outside it, or at its own ends) the marks are removed, otherwise added. `*` and `**` are told apart by counting stars (1 = italic, 2 = bold, 3 = both). No selection: insert the pair with the cursor between.
- **setHeading** replaces any `#`…`######` prefix; list items are left alone.
- **setListType** keeps an item's indent; a heading's `#` prefix is dropped; numbers count from 1 per indent level over the selected lines; a checkbox keeps its tick when it stays a checkbox. When every selected non-blank line is already that kind, the markers (and indents) are removed.
- **moveItem**: siblings are items at the same indent within the same parent; a blank line ends a list. Two numbered siblings swap their numbers so the list stays in order.
- **Positions**: the selection stays on the same text; a selection edge at the very start of a line stays at the start of the line.

## Shortcuts
| Keys | Action |
|---|---|
| Ctrl+B / Ctrl+I / Ctrl+Shift+X | `toggleInline` with `**` / `*` / `~~` |
| Ctrl+Alt+1 / 2 / 3, Ctrl+Alt+0 | `setHeading` 1 / 2 / 3, 0 |
| Ctrl+Shift+7 / 8 / 9 | `setListType` number / bullet / check |
| Alt+D | `insertDate(new Date())` |
| Alt+↑ / Alt+↓ | `moveItem`; when it returns null, CodeMirror's own move line runs |

- Each is one change and one undo step (reuse the dispatch from `list-keymap.ts`; move shared helpers into a small module if needed). Ctrl+I replaces CodeMirror's "select parent syntax".
- Check the keys with a US and a Vietnamese keyboard layout on Windows: use `event.code`-style bindings (e.g. `Digit7`) where the character differs with Shift, so Ctrl+Shift+7 works.
- On Android, a hardware keyboard gets the same shortcuts; the toolbar comes in task 025.

## Screenshots
None. Describe the checks in the pull request: each shortcut once on Windows, undo after each, Alt+↓ on an item with children, and Ctrl+Shift+7 on three lines.

## Tests
- `tests/format.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Links and Ctrl+K (task 022), toggle blocks (020–021), custom shortcuts (task 026), the Android toolbar (task 025).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
