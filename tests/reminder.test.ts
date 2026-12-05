import { describe, expect, it } from "vitest";
import { LEAVE_SYNC_BUDGET_MS, REMINDER_DELAY_MIN, reminderAfterLeave, reminderText } from "../src/core/reminder";

describe("sync reminder (Android)", () => {
  it("says how many changes are waiting", () => {
    expect(reminderText(1)).toBe("1 change not synced. Tap to sync.");
    expect(reminderText(3)).toBe("3 changes not synced. Tap to sync.");
  });

  it(`schedules a reminder ${REMINDER_DELAY_MIN} minutes after leaving with changes that didn't sync`, () => {
    const now = new Date("2026-12-06T10:00:00.000Z");
    expect(reminderAfterLeave(2, now)).toEqual({
      kind: "schedule",
      at: new Date("2026-12-06T10:30:00.000Z"),
      text: "2 changes not synced. Tap to sync.",
    });
  });

  it("cancels any reminder when everything synced", () => {
    expect(reminderAfterLeave(0, new Date())).toEqual({ kind: "cancel" });
  });

  it("gives the leave sync a few seconds at most", () => {
    expect(LEAVE_SYNC_BUDGET_MS).toBe(8000);
  });
});
