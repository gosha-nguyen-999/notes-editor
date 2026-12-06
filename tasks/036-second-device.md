# Task 036: Second device: detection, device entries, merge / import / discard local notes

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Connecting a device to GitHub does the right thing for what is already there:
- a repo another device uses → download its notes, and ask what to do with this device's own notes if it has any;
- a fresh repo → upload this device's notes;
- a repo of markdown the app didn't make → ask first.

Each device leaves a small entry in the repo, so they can be listed. The same flow is the way forward after "The notes folder changed" (task 031) and for a new **Reset sync data** action. Task 035 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Welcome and sign-in screen" (**Second device**, **How the app knows an account already has notes**).
- `src/core/sync-run.ts` (with an empty base, sync never deletes anything: every difference is an add or an `add-add` conflict), `src/core/account.ts`, the Connect screen (029), conflicts (033), the notes-folder guard (031).

## A clarification of the marker
DECISIONS uses `.notes-editor/settings.json` as the marker, but the template repo (task 037) ships a default settings file. So a repo counts as **existing** when it has at least one entry in `.notes-editor/devices/`; that is written by the first device to connect. Settings alone means the template, which counts as **fresh**.

## Core logic: `src/core/second-device.ts`
The tests rely on these exact names:
```ts
export type RepoKind = "fresh" | "existing" | "foreign";
export const DEVICES_DIR = ".notes-editor/devices";
export function classifyRepo(paths: string[]): RepoKind;          // paths of the remote tree
export interface DeviceEntry { name: string; platform: "windows" | "android"; lastSync: string }
export function deviceEntryPath(id: string): string;
export function newDeviceId(random?: () => number): string;       // 12 chars a–z0–9
export function parseDeviceEntry(text: string | null): DeviceEntry | null;
export function serializeDeviceEntry(e: DeviceEntry): string;
export function deviceEntryDue(entry: DeviceEntry | null, now: Date): boolean;   // once per UTC day
export function importFolderName(deviceName: string, existingTopNames: string[]): string;
export function planImport(localPaths: string[], folder: string): { from: string; to: string }[];
```

## The flow (after Connect in task 029, before the first sync)
1. Read the remote tree (`getHead` + `getFiles`) and call `classifyRepo`. Also check whether this device has local pages.
2. Act on the result:
   - **fresh**: sync normally. Local notes upload and template pages download. Show "Your notes are being uploaded".
   - **existing**, no local pages: sync normally (downloads). Show "Your notes are being downloaded".
   - **existing**, with local pages: ask, in a dialog that can't be dismissed by accident:
     - **Merge them in**: sync with the empty base as is. Same-path pages become `add-add` conflicts (task 033); everything else is added.
     - **Import as a separate folder**: create the page `importFolderName(deviceName, top-level names here and on GitHub)`, move every local page under it with `planImport` (through the page store, so folders and pages stay consistent), then sync.
     - **Discard local notes**: warn first ("N pages on this device will be removed from the notes folder. A copy is kept on this device for 30 days."). Move them into the device folder under `discarded/<YYYY-MM-DD HHMM>/` (not synced), then sync. Delete these copies after 30 days at start-up.
   - **foreign**: ask "This repo already has markdown files that weren't made by Notes Editor. Use them as your notes?" with **Use them** (continue as existing) and **Choose another repo** (back to Connect, nothing written).
3. **Device entry**:
   - Store `deviceId` (from `newDeviceId`) in the account file, adding an optional field to `Account`.
   - Write `.notes-editor/devices/<id>.json` locally before the first sync, so it goes up with it. That also marks the repo as existing for the next device.
   - In later syncs, rewrite it only when `deviceEntryDue` says so, and only in a sync that already has other changes to send. Device entries should never add commits of their own, except for the first one.
4. **Account menu** (029): list the devices from the entries (name, platform, last sync date), this device marked "(this device)".

## Reset sync data, and a changed notes folder
- **Reset sync data**: an item in the account menu, behind a confirm. It deletes `sync-state.json`, `sync-base/` and `conflicts.json`, then runs step 1 above as a reconnect. Since the base is empty, nothing can be deleted on either side; differences become conflicts to resolve.
- **Notes folder changed** (task 031's guard): the paused message gets a **Set up sync for this folder** button, which does a reset for the new folder (it then gets the same Merge / Import / Discard choice if it has pages) and rewrites `sync-root.txt`.

## Screenshots
- Windows: `windows-second-device-choice.png` (the Merge / Import / Discard dialog), `windows-devices-list.png` (account menu with two devices).
- Android emulator: `android-second-device-choice.png`.
- Check, no screenshot, on a throwaway repo:
  - the PC connects first (fresh, uploads);
  - the phone with no notes connects (downloads);
  - the phone with its own notes connects in each mode;
  - Import gives an "Imported from …" page on both devices after syncing;
  - Discard keeps the copy in the device folder;
  - a repo with only a README and docs asks first;
  - Reset sync data with one changed page gives exactly one conflict and deletes nothing.

## Tests
- `tests/second-device.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Removing other devices' entries, Google (V2), the template repo itself (037).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/036/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
