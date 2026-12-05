# Task 025: Android toolbar above the keyboard

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
On the phone, a row of buttons sits just above the keyboard while you type: outdent, indent, checkbox, bold, link, toggle block and undo. It reuses the actions behind the desktop shortcuts. Task 024 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Shortcuts" (the Android toolbar line), stage 0 notes on the keyboard and the web view.
- `src/editor/lists.ts` (`listIndent` / `listOutdent`), `src/editor/format.ts` (`toggleInline`, `setListType`), `src/editor/checkboxes.ts`, `src/editor/toggle-edit.ts` (`wrapInToggle`), the Ctrl+K link form (task 022), `src/editor/list-keymap.ts` (dispatch helpers).

## Core logic: `src/editor/toolbar.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
import type { TextState } from "./lists";

export const TOOLBAR_ITEMS: readonly ["outdent", "indent", "checkbox", "bold", "link", "toggle", "undo"];
export type ToolbarItem = (typeof TOOLBAR_ITEMS)[number];
export interface ToolbarState {
  inList: boolean;       // the selection start's line is a list item
  canOutdent: boolean;   // …and it is indented
  isCheck: boolean;      // …and it has a checkbox
  inBold: boolean;       // the selection is inside one **…** on that line
  inToggleTitle: boolean; // that line is a <summary>…</summary> line
}
export function toolbarState(s: TextState): ToolbarState;
/** CSS px of the window covered by the keyboard: window height − visualViewport height − its offsetTop, at least 0, rounded. */
export function keyboardInset(windowHeight: number, viewportHeight: number, viewportOffsetTop: number): number;
```

## The toolbar
- Shown only on touch screens narrower than 700 px, only while the editor has focus and the keyboard is open (`keyboardInset > 0`, from `window.visualViewport` resize and scroll events). Placed with `position: fixed` at `bottom: keyboardInset`; the editor gets that much bottom padding plus the toolbar height, so the cursor line is never hidden behind it.
- One row of 7 icon buttons, each at least 44×44 px, evenly spread, `--surface` background with a top `--border` line. Use simple inline SVG or text glyphs (⇤ ⇥ ☐ **B** 🔗 ▶ ↶ are fine as a start); every button has an `aria-label`.
- Buttons, using the existing helpers (each one change, one undo step):
  - **Outdent / Indent**: `listOutdent` / `listIndent`; outdent disabled when `!canOutdent`, both disabled when `!inList`.
  - **Checkbox**: on a checkbox item, toggle it (`toggleCheckboxes`); otherwise `setListType(s, "check")`.
  - **Bold**: `toggleInline(s, "**")`; shown pressed when `inBold`.
  - **Link**: opens the link form (task 022).
  - **Toggle**: `wrapInToggle`, disabled when `inToggleTitle`.
  - **Undo**: CodeMirror `undo`; disabled when `undoDepth` is 0.
- Pressing a button must not close the keyboard or move focus: handle `pointerdown` with `preventDefault()` and run the action on `click`.
- State refreshes on every selection or document change.
- Vietnamese typing (Gboard Telex) must keep working: run actions only between compositions (`view.composing` false); if a composition is active, end it first by blurring and refocusing, or skip the action.

## Screenshots
- Android emulator: `android-toolbar.png` (keyboard open, cursor on an indented checkbox item inside bold text, so Outdent is enabled and Bold shows pressed), `android-toolbar-toggle.png` (after pressing Toggle on a line).
- Check, no screenshot: every button keeps the keyboard open; Undo reverts one button press at a time; typing Vietnamese with Telex right after a button press works; rotating the phone keeps the toolbar on the keyboard.
- Windows: the toolbar never shows (say so).

## Tests
- `tests/toolbar.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Customising the buttons (task 026 covers shortcuts only), more buttons, a toolbar on Windows.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/025/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
