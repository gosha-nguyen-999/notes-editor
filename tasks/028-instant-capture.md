# Task 028: Instant capture (Windows)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
A global shortcut (Ctrl+Alt+N by default, configurable) opens a small capture box over any app, even when the main window is closed or hidden. Type, press Enter, and the text is added to the **Inbox** page in the capture folder. Target: about 2 seconds from shortcut to saved. Esc cancels. Task 027 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Navigation and search" (**Instant capture**, Quick capture), "Settings" (capture folder), "Shortcuts".
- `src/core/settings.ts` (`captureFolder`), `src/core/shortcuts.ts` (`capture` command), `src/core/pages.ts`, the notes-folder work (task 027).

## Core logic: `src/core/capture.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
/** "" → "Inbox.md"; "Work" → "Work/Inbox.md". */
export function inboxPath(captureFolder: string): string;
/** The capture as list lines: "- text" (a marker the user typed is kept), later lines indented 2 spaces,
 *  blank edge lines dropped; null when there's nothing. */
export function captureLines(text: string): string[] | null;
/** New file text, or null for an empty capture. A new or empty file starts with "# Inbox". Appends directly
 *  after a list (or its indented lines); otherwise after one blank line. Always ends with one "\n". */
export function appendCapture(existing: string | null, text: string): string | null;
```

## Windows behaviour
- **Global shortcut**: `tauri-plugin-global-shortcut` (allowed for this task). Register the `capture` command's key from the settings (task 026). Re-register when the settings change, and skip it when turned off. If Windows refuses the key because another app owns it, show a toast: "Ctrl+Alt+N is used by another app; change `capture` in settings."
- **Stay running**: closing the main window hides it instead of quitting, so the shortcut keeps working. A tray icon gives **Open Notes Editor** and **Quit**. Quit flushes saves (task 007) as closing does today. A single click on the tray icon opens the main window. Start at login is out of scope.
- **Capture box**: a second window, made once and reused, so it opens fast:
  - About 520×140, no title bar, always on top, centred on the screen with the mouse, rounded, with a shadow.
  - One multi-line text field with the placeholder "Add to Inbox…", plus a small muted hint below: "Enter to save · Shift+Enter new line · Esc cancel".
  - It takes focus when shown; open it already shown and focused (no fade-in).
  - **Enter** saves and hides it. **Esc**, or the box losing focus, hides it without saving; the text is kept for the next open only if Esc wasn't pressed.
- **Saving**:
  - Read `inboxPath(captureFolder)`, apply `appendCapture`, and write it, creating parent folders and pages if needed through the page store rules.
  - If the Inbox page is open in the main window, the main window must show the new line right away: an event tells it to reload that page, using the same path as outside edits, keeping the cursor.
  - Never lose a capture. If writing fails, show the box again with the text and an error line.
- **Timing**: measure from the key press to the file being written, and put the median of 10 tries in the PR. Aim for under 2 s on first use and under 0.5 s after.
- No notes folder chosen yet (task 027): the box says "Choose a notes folder first" with a button that opens the main window.

## Android
- Nothing new here. The Android tile or widget is V2. The `capture` shortcut stays absent on Android (task 026).

## Screenshots
- Windows: `windows-capture.png` (the box over another app, for example Notepad), `windows-capture-saved.png` (the Inbox page after two captures, one multi-line).
- Check, no screenshot:
  - The shortcut works with the main window closed to the tray, and after Quit it no longer does.
  - Captures arrive in an open Inbox page right away.
  - The timing numbers.

## Tests
- `tests/capture.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Android capture (V2), start at login, capturing into pages other than the Inbox, sync after capture (task 034).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/028/` and the checks described in the pull request.
- [x] No new dependencies except `tauri-plugin-global-shortcut` (and Tauri's built-in tray feature).
- [x] Pull request opened with the description from `AGENTS.md`.
