# Task 021: Toggle blocks, part 2 (make, remove, default state)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Make a toggle from a line or a selection (Ctrl+Shift+.), remove a toggle while keeping its content, and change whether it starts open or closed. Nesting works. Task 020 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Toggle blocks**: the blank lines GitHub needs, an action removes a toggle keeping its content, **Default state** changed only by a command), "Shortcuts" (Ctrl+Shift+.).
- `src/editor/toggles.ts`, `src/editor/list-keymap.ts` (dispatch helpers), `src/editor/format-keymap.ts`.

## Core logic: `src/editor/toggle-edit.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
import type { TextState } from "./lists";
import type { Toggle } from "./toggles";

export function encodeTitle(s: string): string;            // & < > as &amp; &lt; &gt;
export function toggleAt(doc: string, line: number): Toggle | null;  // innermost toggle whose lines include `line`
/** The first line touched by the selection (trimmed, escaped) becomes the title; the other selected lines the content.
 *  Written as: <details> / <summary>Title</summary> / blank / content (or one empty line) / blank / </details>.
 *  No content: cursor on the empty content line. With content: the content is selected. */
export function wrapInToggle(s: TextState): TextState;
/** Removes the innermost toggle around `line`: the title stays as a plain line (decoded), the content stays,
 *  the tag lines and the blank lines right after the summary and right before </details> go. null outside a toggle. */
export function removeToggle(s: TextState, line: number): TextState | null;
/** Rewrites only the <details> line: "<details open>" or "<details>". null outside a toggle. */
export function setToggleDefault(s: TextState, line: number, open: boolean): TextState | null;
```

## In the editor
- **Ctrl+Shift+.** (`event.code` `Period`): `wrapInToggle` on the main selection. The new toggle shows open on screen (as a peek if its default is closed), so the user can type into it.
- **Toggle menu**: a small "⋯" button at the right end of a toggle's title line, shown on hover on Windows and always on the phone. Items: **Start open** / **Start closed** (whichever isn't the current default; `setToggleDefault`), **Remove toggle** (`removeToggle`). Same popup style as the row menu (task 008). After changing the default, drop this toggle's peek so it shows in its new default state.
- Each action is one change and one undo step (reuse the dispatch helpers).
- Check 3 levels of nesting: make a toggle inside a toggle inside a toggle, peek each, remove the middle one.

## Screenshots
- Windows: `windows-toggle-menu.png` (the menu open on a toggle), `windows-toggle-nested.png` (3 levels).
- Android emulator: `android-toggle-menu.png`.
- Check, no screenshot: the file written for a new toggle renders as a toggle on GitHub (paste it into a GitHub comment preview or a gist preview, and say so).

## Tests
- `tests/toggle-edit.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Drag and drop, converting a list item's children to a toggle, the Android toolbar button (task 025).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/021/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
