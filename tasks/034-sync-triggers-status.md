# Task 034: Sync triggers, status, sync log, and waiting before quitting

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Sync runs by itself at the right moments. One status in the corner says how things stand. A sync log explains what happened. Quitting on Windows waits a few seconds for a last sync, and it also warns about changes that failed to save. Task 033 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Sync" (**When**, **Status**, **Sync log**), "Shortcuts" (Ctrl+S: a short status message).
- The sync wiring from tasks 031–033, `src/core/autosave.ts` (save failures), and the tray and close behaviour from task 028.

## Core logic: `src/core/sync-status.ts`
The tests rely on these exact names:
```ts
export type SyncStatus =
  | { kind: "not-connected" } | { kind: "syncing" } | { kind: "offline"; pending: number }
  | { kind: "error"; message: string; needsToken: boolean } | { kind: "conflicts"; count: number }
  | { kind: "pending"; pending: number } | { kind: "synced" };
export interface StatusInput { connected: boolean; online: boolean; syncing: boolean; pending: number; conflicts: number;
  lastError: { message: string; needsToken: boolean } | null }
export function syncStatus(s: StatusInput): SyncStatus;   // priority: not-connected, syncing, offline, error, conflicts, pending, synced
export function statusLabel(s: SyncStatus): string;      // see the tests
export interface LogEntry { at: string; ok: boolean; summary: string; details: string[] }
export const MAX_LOG = 100;
export function logEntryFor(r: SyncResult, at: Date): LogEntry;
export function addLogEntry(log: LogEntry[], e: LogEntry): LogEntry[];  // newest first, at most MAX_LOG
export type Trigger = "start" | "focus" | "online" | "manual" | "edit" | "leave" | "closing";
export const EDIT_DELAY_MS = 45_000;
export const FOCUS_GAP_MS = 10_000;
export class SyncScheduler {
  constructor(run: () => Promise<void>, now?: () => number);
  online: boolean; paused: boolean;
  trigger(t: Trigger): void;
  readonly isRunning: boolean; readonly hasTimer: boolean;
}
```
- **Scheduler rules** (see the tests):
  - `edit` (re)starts a 45 s timer;
  - `start`, `focus`, `online`, `leave` and `closing` sync at once while online and not paused;
  - `focus` within 10 s of the last start is ignored;
  - `manual` always runs, even offline or paused, to report the result;
  - one sync at a time, plus at most one queued after it;
  - any sync cancels a pending typing timer.
- **"pending"** is a small addition to the five statuses in DECISIONS: online, saved, but not synced yet. It stops the status claiming "Synced" during the 45 s wait.

## In the app
- **Triggers**:
  - app start (after the tree loads) → `start`;
  - window focus or visibility back → `focus`;
  - the `online` event → `online` (the `offline` event sets `scheduler.online = false`);
  - every save of a synced file → `edit`;
  - Ctrl+S or the status's **Sync now** → `manual`;
  - hiding the main window to the tray (Windows) → `leave`.
  - Android leaving is task 035.
- **After each sync**:
  - add `logEntryFor` to `sync-log.json` in the device folder;
  - update `conflicts.json` (task 033);
  - an `auth` error sets `scheduler.paused = true` until the token is updated;
  - `offline` sets `online = false`;
  - other errors set `lastError` until the next successful sync.
- **First sync into an empty repo** (found in task 032): `runSync` sends the first file with `createFirstFile`, then starts again and finds it `same`, so `uploaded` is empty and the toast says "Nothing to sync". Fix this in `src/core/sync-run.ts`: add that path to `uploaded` in the final result, and make the result's `message` the first-file message when no later commit was made. Add a test in a new `tests/sync-run-first.test.ts`.
- **Pending count**: the number of synced files that differ from the base. Keep a set of paths saved since the last sync, seeded at start-up by comparing `scanLocal` with the base. Clear each path when a sync uploads it.
- **Status**:
  - a small item at the bottom of the sidebar, next to Trash: a dot and `statusLabel` (green synced, blue syncing, grey offline or pending, amber conflicts, red error); on the phone, in the side menu header;
  - clicking it opens a popup with the label, the time of the last successful sync ("Last synced 10:42"), the error message if any, **Sync now**, **Show conflicts** when there are some, **Update token** when `needsToken`, and **Sync log**.
  - The Ctrl+S toast from task 031 is replaced by a short version of the status: "Synced", "Offline: 3 changes will sync later", or the error.
- **Sync log**: a dialog listing the entries (local time, summary, error ones in red). Click an entry to expand its details.
- **Quitting (Windows, tray → Quit, or closing when there's no tray)**:
  - Save everything first.
  - If a save failed (task 007 marks it), ask: "Some changes couldn't be saved. Retry / Quit anyway".
  - If connected, online and something is pending, show a small "Syncing before closing…" window and run a sync, waiting at most 5 s, then quit. A sync that hasn't finished by then is abandoned before step 6 of task 031, so it's safe: nothing local changes until the ref moved.
  - Offline: quit straight away. The changes stay pending.

## Screenshots
- Windows: `windows-status-synced.png`, `windows-status-popup.png` (with an error), `windows-sync-log.png` (a few entries, one expanded), `windows-quit-syncing.png`.
- Android emulator: `android-status.png`.
- Check, no screenshot:
  - typing then waiting about 45 s syncs once;
  - switching windows triggers a sync;
  - unplugging the network shows "Offline (N pending)", and plugging it back syncs by itself;
  - an expired or revoked token shows "Error: update token" and stops automatic syncs until it's updated;
  - quitting with pending changes uploads them.

## Tests
- `tests/sync-status.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Android leaving and the reminder notification (035), the second-device flow (036), retries with backoff beyond the triggers above.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/034/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
