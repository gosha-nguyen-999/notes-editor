export const REMINDER_DELAY_MIN = 30;
export const LEAVE_SYNC_BUDGET_MS = 8000;

export function reminderText(pending: number): string {
  return pending === 1
    ? "1 change not synced. Tap to sync."
    : `${pending} changes not synced. Tap to sync.`;
}

export type ReminderAction =
  | { kind: "schedule"; at: Date; text: string }
  | { kind: "cancel" };

export function reminderAfterLeave(pending: number, now: Date): ReminderAction {
  if (pending <= 0) {
    return { kind: "cancel" };
  }
  const at = new Date(now.getTime() + REMINDER_DELAY_MIN * 60_000);
  return {
    kind: "schedule",
    at,
    text: reminderText(pending),
  };
}
