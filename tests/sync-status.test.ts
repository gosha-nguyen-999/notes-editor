import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EDIT_DELAY_MS,
  FOCUS_GAP_MS,
  MAX_LOG,
  SyncScheduler,
  addLogEntry,
  logEntryFor,
  statusLabel,
  syncStatus,
  type StatusInput,
} from "../src/core/sync-status";

const base: StatusInput = { connected: true, online: true, syncing: false, pending: 0, conflicts: 0, lastError: null };

describe("syncStatus and statusLabel", () => {
  const label = (s: Partial<StatusInput>) => statusLabel(syncStatus({ ...base, ...s }));

  it("shows one overall status, the most important first", () => {
    expect(label({ connected: false, syncing: true })).toBe("This device only");
    expect(label({ syncing: true, online: false, conflicts: 2 })).toBe("Syncing…");
    expect(label({ online: false, pending: 3, lastError: { message: "x", needsToken: false } })).toBe("Offline (3 pending)");
    expect(label({ online: false })).toBe("Offline");
    expect(label({ lastError: { message: "Token expired", needsToken: true }, conflicts: 1 })).toBe("Error: update token");
    expect(label({ lastError: { message: "Boom", needsToken: false } })).toBe("Error");
    expect(label({ conflicts: 2, pending: 1 })).toBe("Conflicts (2)");
    expect(label({ pending: 4 })).toBe("4 not synced yet");
    expect(label({})).toBe("Synced");
  });

  it("keeps the error message for the status popup", () => {
    expect(syncStatus({ ...base, lastError: { message: "Token expired", needsToken: true } })).toEqual({
      kind: "error",
      message: "Token expired",
      needsToken: true,
    });
  });
});

describe("sync log", () => {
  const at = new Date("2026-12-06T10:00:00.000Z");
  const ok = {
    ok: true as const,
    commit: null,
    message: null,
    uploaded: ["a.md", "b.md"],
    downloaded: ["c.md"],
    deletedLocal: ["d.md"],
    merged: ["e.md"],
    conflicts: [{ path: "f.md", kind: "merge" as const, remoteSha: "0".repeat(40), remoteText: "" }],
    skipped: [],
    caseClashes: [["N.md", "n.md"]],
  };

  it("sums up a sync in words, with one line per file", () => {
    expect(logEntryFor(ok, at)).toEqual({
      at: "2026-12-06T10:00:00.000Z",
      ok: true,
      summary: "Sent 2, received 2, merged 1; 1 page needs attention",
      details: [
        "Sent a.md",
        "Sent b.md",
        "Received c.md",
        "Deleted here d.md",
        "Merged e.md",
        "Conflict f.md",
        "Skipped (names differ only in capitals): N.md, n.md",
      ],
    });
  });

  it("says when there was nothing to do, and records errors", () => {
    const empty = { ...ok, uploaded: [], downloaded: [], deletedLocal: [], merged: [], conflicts: [], caseClashes: [] };
    expect(logEntryFor(empty, at).summary).toBe("Nothing to sync");
    expect(logEntryFor({ ok: false, error: "offline", message: "Can't reach GitHub." }, at)).toEqual({
      at: "2026-12-06T10:00:00.000Z",
      ok: false,
      summary: "Can't reach GitHub.",
      details: [],
    });
  });

  it(`keeps the newest ${MAX_LOG} entries, newest first`, () => {
    let log = [] as ReturnType<typeof addLogEntry>;
    for (let i = 0; i < MAX_LOG + 5; i++) log = addLogEntry(log, { at: String(i), ok: true, summary: "", details: [] });
    expect(log).toHaveLength(MAX_LOG);
    expect(log[0].at).toBe(String(MAX_LOG + 4));
  });
});

describe("SyncScheduler", () => {
  let now = 0;
  let runs = 0;
  let release: (() => void) | null = null;
  const make = (wait = false) =>
    new SyncScheduler(
      () => {
        runs++;
        return wait ? new Promise<void>((r) => (release = r)) : Promise.resolve();
      },
      () => now,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    now = 100_000;
    runs = 0;
    release = null;
  });
  afterEach(() => vi.useRealTimers());

  it("syncs at once on start, online and manual", async () => {
    const s = make();
    s.trigger("start");
    await vi.runAllTimersAsync();
    s.trigger("manual");
    await vi.runAllTimersAsync();
    s.online = false;
    s.trigger("online");
    await vi.runAllTimersAsync();
    expect(runs).toBe(3);
    expect(s.online).toBe(true);
  });

  it(`syncs ${EDIT_DELAY_MS / 1000} s after typing stops, restarting the wait on each edit`, async () => {
    const s = make();
    s.trigger("edit");
    await vi.advanceTimersByTimeAsync(EDIT_DELAY_MS - 1000);
    s.trigger("edit");
    await vi.advanceTimersByTimeAsync(EDIT_DELAY_MS - 1000);
    expect(runs).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(runs).toBe(1);
    expect(s.hasTimer).toBe(false);
  });

  it("ignores focus right after a sync started", async () => {
    const s = make();
    s.trigger("start");
    await vi.runAllTimersAsync();
    now += FOCUS_GAP_MS - 1;
    s.trigger("focus");
    now += 2;
    s.trigger("focus");
    await vi.runAllTimersAsync();
    expect(runs).toBe(2);
  });

  it("runs one sync at a time and one more afterwards if asked meanwhile", async () => {
    const s = make(true);
    s.trigger("manual");
    s.trigger("manual");
    s.trigger("leave");
    expect(runs).toBe(1);
    expect(s.isRunning).toBe(true);
    release!();
    await vi.runAllTimersAsync();
    expect(runs).toBe(2);
    release!();
    await vi.runAllTimersAsync();
    expect(runs).toBe(2);
    expect(s.isRunning).toBe(false);
  });

  it("doesn't sync by itself while offline or paused, but a manual sync still runs", async () => {
    const s = make();
    s.online = false;
    s.trigger("start");
    s.trigger("focus");
    s.trigger("edit");
    await vi.runAllTimersAsync();
    expect(runs).toBe(0);
    s.trigger("manual");
    await vi.runAllTimersAsync();
    expect(runs).toBe(1);
    s.online = true;
    s.paused = true;
    s.trigger("focus");
    await vi.runAllTimersAsync();
    expect(runs).toBe(1);
  });

  it("a sync cancels a pending typing timer", async () => {
    const s = make();
    s.trigger("edit");
    s.trigger("manual");
    await vi.runAllTimersAsync();
    expect(runs).toBe(1);
  });
});
