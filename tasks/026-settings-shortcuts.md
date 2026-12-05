# Task 026: Settings file, custom shortcuts and the cheat sheet

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The app reads `.notes-editor/settings.json` from the notes folder. Users can change or turn off any shortcut there (desktop and Android kept separate), with a clash check. Ctrl+/ shows a cheat sheet of every shortcut. All app shortcuts go through one table, and AltGr never triggers a Ctrl+Alt shortcut. Task 025 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Settings", "Shortcuts", "Security" (broken settings file → defaults with a warning that doesn't block work), "Navigation and search" (cheat sheet).
- Every place that handles shortcut keys today: `src/editor/format-keymap.ts`, `src/editor/links-extension.ts` (Ctrl+K), `src/editor/toggles-extension.ts` (Ctrl+Shift+.), the paste and find tasks (023, 024), `src/ui/App.tsx` (Ctrl+P, Ctrl+Shift+F, Alt+[ / ], Alt+N …).

## Core logic
Pure TypeScript. The tests rely on these exact names.

`src/core/shortcuts.ts`:
```ts
export type CommandGroup = "Format" | "Lists" | "Pages" | "Navigation" | "Other";
export interface Command { id: string; label: string; group: CommandGroup; key: string | null; android?: false }
export const COMMANDS: readonly Command[];   // see the test for the ids and default keys; capture has android: false
export const RESERVED_KEYS: readonly string[]; // Ctrl+A, Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+Y, Ctrl+Z, Ctrl+Shift+Z
/** "shift+ctrl+x" → "Ctrl+Shift+X"; null if invalid. Keys: A–Z, 0–9, F1–F12, [ ] . , / ; ' - = ` \,
 *  Enter Tab Space Backspace Delete Esc Up Down Left Right Home End PageUp PageDown. Needs Ctrl or Alt except F-keys.
 *  "Mod" and "Cmd" mean Ctrl. */
export function normalizeKey(text: string): string | null;
export interface KeyInput { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; altGraph: boolean }
/** By event.code; Meta counts as Ctrl; null for AltGr (event.getModifierState("AltGraph")), lone modifiers, unknown keys. */
export function keyFromEvent(e: KeyInput): string | null;
export type Platform = "desktop" | "android";
export interface ShortcutProblem { command: string; value: string; reason: "unknown-command" | "invalid" | "reserved" | "clash"; other?: string }
export interface ResolvedShortcuts { byCommand: Record<string, string | null>; byKey: Map<string, string>; problems: ShortcutProblem[] }
/** User keys win over defaults; between two user keys the command listed first keeps it. "" or null turns a command off. */
export function resolveShortcuts(overrides: Record<string, string | null>, platform: Platform): ResolvedShortcuts;
```

`src/core/settings.ts`:
```ts
export interface Settings {
  version: 1; notesFolder: string; listIndent: 2 | 4; captureFolder: string;
  shortcuts: { desktop: Record<string, string | null>; android: Record<string, string | null> };
}
export const SETTINGS_PATH = ".notes-editor/settings.json";
export function defaultSettings(): Settings;  // notesFolder "", listIndent 2, captureFolder "" (the top level; Inbox.md goes inside it)
/** Never throws; see the tests for which problems warn. Folders use "/" with no leading or trailing "/" and no "..". */
export function parseSettings(text: string | null): { settings: Settings; warnings: string[] };
export function serializeSettings(s: Settings): string;  // 2-space JSON + "\n"
```

## In the app
- **Loading**: read `SETTINGS_PATH` through the notes `FileSystem` at start-up and again when the window regains focus (like outside edits, task 005). The app never writes the file in this task (the setup screen, task 029, will). The page tree hides `.notes-editor` (check it already does, as a dot folder).
- **Warnings**: settings warnings and shortcut problems show once per change as a non-blocking toast, "Settings: 2 problems. Press Ctrl+/ to see them."
- **One shortcut table**: a single keydown handler (high precedence, in the editor and at window level) turns the event into a key with `keyFromEvent`, looks it up in `byKey`, and runs that command. Replace the hard-coded checks listed above with this. Keep CodeMirror's own keys (undo, word moves, Alt+↑/↓ move line where `moveUp`/`moveDown` don't apply, fold keys, Tab) as they are, but our table runs first. Use the `desktop` set on Windows and the `android` set on Android (hardware keyboards).
- **AltGr**: because `keyFromEvent` returns null for AltGr, typing characters such as `@` or `€` with AltGr on European layouts never triggers Ctrl+Alt+1/2/3/0 or Ctrl+Alt+N. Check this with a layout that uses AltGr (for example Polish or German) if you can, and say what you tried.
- **listIndent**: the list keys (task 016) use 2 or 4 spaces from the settings (today a fixed unit).
- `notesFolder` and `captureFolder` are only read and kept for now (used in tasks 028 and 030).
- **Cheat sheet (Ctrl+/)**: a dialog listing every command by group with its current key (or "off"), plus a fixed "Editor" group for CodeMirror's built-in keys (Ctrl+Z / Ctrl+Y undo / redo, Ctrl+Shift+K delete line, Ctrl+Shift+[ / ] fold / unfold, Ctrl+Alt+[ / ] fold / unfold all, F3 / Shift+F3 next / previous match). If there are problems, a "Settings problems" list at the bottom says each one in words ("Ctrl+B for Sync now also belongs to Bold; Bold has no shortcut now"). Esc closes it. On the phone it opens from the page's ⋯ menu as "Keyboard shortcuts".

## Screenshots
- Windows: `windows-cheat-sheet.png` (with one clash in the settings, so the problems list shows), `windows-settings-warning.png` (the toast after breaking the JSON by hand).
- Android emulator: `android-cheat-sheet.png`.
- Check, no screenshot: changing Bold to Ctrl+Shift+B in the file and focusing the window makes Ctrl+Shift+B bold and Ctrl+B do nothing; AltGr typing (see above).

## Tests
- `tests/shortcuts.test.ts` and `tests/settings.test.ts`. Make them pass. Don't edit them.
- All other tests must still pass.

## Out of scope
- A settings screen (V2), the global capture shortcut itself (task 028), writing the settings file (task 029).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/026/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
