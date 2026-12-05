# Task 011: Remember where you left off (device state)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
On start, the app reopens the last page at the same cursor and scroll position, with the same pages expanded in the tree. This is kept per device, in the app data folder, never in the notes folder (so it never creates commits). Task 010 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Settings" (the device-only row), "Navigation and search" (**Reopen where you left off**), "Platform layer" rule in `AGENTS.md`.
- `src/platform/index.ts`, `src/platform/tauri-fs.ts`, `src-tauri/src/lib.rs`, `src-tauri/src/notes_fs.rs`, `src/ui/App.tsx`, `src/ui/Editor.tsx`.

## Core logic: `src/core/device-state.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export const MAX_PLACES = 200;
export interface PagePlace { cursor: number; scrollTop: number } // cursor: character offset; scrollTop: pixels
export interface DeviceState {
  version: 1;
  lastPage: string | null;
  expanded: string[];
  places: ({ path: string } & PagePlace)[]; // most recent first, at most MAX_PLACES
}
export function emptyDeviceState(): DeviceState;
/** Never throws: a missing or broken file gives the empty state; bad entries are dropped (see the tests). */
export function parseDeviceState(text: string | null): DeviceState;
export function serializeDeviceState(s: DeviceState): string;

// Each returns a new state and leaves the old one unchanged.
export function setLastPage(s: DeviceState, path: string | null): DeviceState;
export function setExpanded(s: DeviceState, expanded: ReadonlySet<string>): DeviceState;
export function rememberPlace(s: DeviceState, path: string, place: PagePlace): DeviceState;
export function placeOf(s: DeviceState, path: string): PagePlace | null;
export function remapInside(s: DeviceState, from: string, to: string): DeviceState; // after rename / move
export function forgetInside(s: DeviceState, path: string): DeviceState;            // after a page goes to the trash
export function pruneToTree(s: DeviceState, tree: TreeNode[]): DeviceState;         // on start: drop paths that aren't pages

export class DeviceStateStore {
  constructor(fs: FileSystem, file?: string); // file defaults to "device-state.json"
  load(): Promise<DeviceState>;               // never throws
  save(s: DeviceState): Promise<void>;
}
```

## Platform
- Add `deviceFileSystem(): FileSystem` to `src/platform/index.ts`: a second `FileSystem` rooted at `<app data>/device/` (beside the existing `<app data>/notes/`). Reuse `NotesFs` in Rust with that second root (e.g. a second managed state and commands, or a `root` argument limited to `"notes"` and `"device"`). Paths must stay inside their root, as for notes; add a Rust test that a device path can't reach the notes folder (`../notes/x.md` is refused).
- The interface still never calls Tauri directly.

## Rules
- **On start:** load the state, then (after the tree loads and `purgeExpired`) `pruneToTree`. Restore the expanded set. If `lastPage` is set, open it and put the cursor and scroll back from `placeOf` (clamp the cursor to the text length; set the scroll after the editor has laid out the text). If nothing is saved for that page, cursor at the start, as now. On Windows the editor gets focus; on the phone, open the page screen (Back goes to the tree) without opening the keyboard.
- **While working:** update `lastPage` when a page opens or closes ("Choose a page" → null), the expanded set when it changes, and the open page's place when the cursor moves or the page scrolls, and when leaving the page.
- **After page actions:** rename and move → `remapInside`; trash → `forgetInside`; restore needs nothing.
- **Saving:** write at most once a second (debounce), and right away when the app closes (`onAppClosing`) or goes to the background (`visibilitychange` to hidden, which covers Android). A failed save is ignored silently: this is convenience data. Never write note text into this file.

## Screen spec
No visible change, except that the app opens where you left it.

## Screenshots
None. Describe in the pull request:
- Windows: open Work › Week 2, put the cursor in the middle of a long page and scroll, expand Archive, close the app, start it: same page, cursor, scroll, and expanded pages.
- Android emulator: the same, leaving the app with the Home button and stopping it from the recent-apps screen.
- Rename Work while Week 2 is open, restart: Week 2 reopens under the new name.

## Tests
- `tests/device-state.test.ts`. Make it pass. Don't edit it.
- The new Rust test, and all other tests must still pass.

## Out of scope
- Recent pages list (task 012), fold state (task 019), window size and position.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks above described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
