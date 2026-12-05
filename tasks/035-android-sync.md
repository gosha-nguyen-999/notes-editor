# Task 035: Android: sync when leaving the app, reminder notification

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
On the phone, sync runs when you switch away from the app or lock the screen. If changes couldn't sync (offline, or out of time), the phone shows a reminder later: "2 changes not synced. Tap to sync." Tapping it opens the app, which syncs. The reminder is cancelled as soon as a sync succeeds. Nothing has to be hosted. Task 034 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Sync" (**When**: leaving the app on Android; **Sync reminder (Android)**), "Out of scope" (true background sync).
- `src/core/sync-status.ts` (`SyncScheduler`, triggers), the sync wiring from task 034.

## Core logic: `src/core/reminder.ts`
The tests rely on these exact names:
```ts
export const REMINDER_DELAY_MIN = 30;
export const LEAVE_SYNC_BUDGET_MS = 8000;
export function reminderText(pending: number): string;    // "1 change not synced. Tap to sync." / "3 changes …"
export type ReminderAction = { kind: "schedule"; at: Date; text: string } | { kind: "cancel" };
export function reminderAfterLeave(pending: number, now: Date): ReminderAction;
```

## In the app (Android only)
- **Leaving**: on `visibilitychange` to hidden (switching apps, the home button, locking), do this:
  1. Flush saves, then trigger `leave` on the scheduler (task 034).
  2. Wait for that sync for at most `LEAVE_SYNC_BUDGET_MS`. Android may pause the web view sooner; that's fine, because a cut-off sync is safe (task 031).
  3. Then apply `reminderAfterLeave(pending, now)`.
- **Reminder**:
  - Use `tauri-plugin-notification` (allowed for this task) to schedule a local notification at `at`, replacing any earlier one (a fixed id), in a channel "Sync reminders" with default importance.
  - Ask for the notification permission (Android 13+) the first time a reminder would be scheduled. If it's refused, never ask again, and the status popup (task 034) shows "Reminders are off" with a link to the app's system settings.
- **Cancelling**: cancel the reminder after every successful sync that leaves `pending` at 0, and on app start once a sync succeeds.
- **Tapping the notification** opens the app (or brings it back). Coming back is a `focus` trigger, so it syncs.
- **Coming back** after more than 10 s away also triggers `focus` (the normal rule).
- Windows is unchanged.

## Screenshots
- Android emulator: `android-reminder.png` (the notification in the shade).
- Check, no screenshot:
  - edit a page, then press home: the change reaches GitHub within a few seconds;
  - airplane mode, edit, press home: the reminder appears after the delay (shorten it to 1 minute in a debug build or by changing the system time, and say which you did);
  - tapping it opens the app and syncs once back online;
  - a later successful sync removes a scheduled reminder;
  - refusing the permission is handled without asking again.

## Tests
- `tests/reminder.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Sync while the app is closed (Out of scope in DECISIONS), a Quick Settings tile or widget (V2).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshot in `tasks/screenshots/035/` and the checks described in the pull request.
- [x] No new dependencies except `tauri-plugin-notification`.
- [x] Pull request opened with the description from `AGENTS.md`.
