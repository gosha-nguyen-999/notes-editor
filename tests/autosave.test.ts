import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS, Autosaver } from "../src/core/autosave";

type Call = [string, string];

/** A save function whose calls finish only when the test says so. */
function controlledSave() {
  const calls: Call[] = [];
  const pending: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  const save = (path: string, text: string) =>
    new Promise<void>((resolve, reject) => {
      calls.push([path, text]);
      pending.push({ resolve, reject });
    });
  return { calls, pending, save };
}

/** A save function that finishes straight away. */
function instantSave() {
  const calls: Call[] = [];
  const save = async (path: string, text: string) => {
    calls.push([path, text]);
  };
  return { calls, save };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Autosaver", () => {
  it("waits about 500 ms", () => {
    expect(AUTOSAVE_DELAY_MS).toBe(500);
  });

  it("saves 500 ms after the last change", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([["A", "1"]]);
    expect(a.hasPending()).toBe(false);
  });

  it("restarts the wait on every change and saves only the latest text", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(300);
    a.change("A", "12");
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toEqual([["A", "12"]]);
  });

  it("uses a custom delay", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save, delayMs: 50 });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(50);
    expect(calls).toEqual([["A", "1"]]);
  });

  it("saves the previous page straight away when another page changes", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save });
    a.change("A", "a");
    a.change("B", "b");
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([["A", "a"]]);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([
      ["A", "a"],
      ["B", "b"],
    ]);
  });

  it("flush saves now and nothing is saved again later", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save });
    a.change("A", "x");
    expect(a.hasPending()).toBe(true);
    await a.flush();
    expect(calls).toEqual([["A", "x"]]);
    expect(a.hasPending()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([["A", "x"]]);
  });

  it("flush with nothing to save does nothing", async () => {
    const { calls, save } = instantSave();
    const a = new Autosaver({ save });
    await a.flush();
    expect(calls).toEqual([]);
    expect(a.hasPending()).toBe(false);
  });

  it("never runs two saves of the same page at once, and the last text wins", async () => {
    const s = controlledSave();
    const a = new Autosaver({ save: s.save });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(500);
    expect(s.calls).toEqual([["A", "1"]]);

    a.change("A", "2");
    await vi.advanceTimersByTimeAsync(500);
    expect(s.calls).toEqual([["A", "1"]]); // still waiting for the first save

    s.pending[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.calls).toEqual([
      ["A", "1"],
      ["A", "2"],
    ]);
    expect(a.hasPending()).toBe(true);

    s.pending[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.hasPending()).toBe(false);
  });

  it("counts a save in progress as pending, and flush waits for it", async () => {
    const s = controlledSave();
    const a = new Autosaver({ save: s.save });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(500);
    expect(a.hasPending()).toBe(true);

    let done = false;
    const f = a.flush().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);

    s.pending[0].resolve();
    await f;
    expect(done).toBe(true);
    expect(a.hasPending()).toBe(false);
    expect(s.calls).toEqual([["A", "1"]]);
  });

  it("keeps the text after a failed save, reports it, and saves it on the next flush", async () => {
    let fail = true;
    const calls: Call[] = [];
    const save = async (path: string, text: string) => {
      calls.push([path, text]);
      if (fail) throw new Error("disk full");
    };
    const onError = vi.fn();
    const a = new Autosaver({ save, onError });

    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(500);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBe("A");
    expect(a.hasPending()).toBe(true);

    fail = false;
    await a.flush();
    expect(calls).toEqual([
      ["A", "1"],
      ["A", "1"],
    ]);
    expect(a.hasPending()).toBe(false);
  });

  it("flush does not throw when a save fails", async () => {
    const save = async () => {
      throw new Error("no");
    };
    const onError = vi.fn();
    const a = new Autosaver({ save, onError });
    a.change("A", "1");
    await expect(a.flush()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(a.hasPending()).toBe(true);
  });

  it("retries a failed save after the next change", async () => {
    let fail = true;
    const calls: Call[] = [];
    const save = async (path: string, text: string) => {
      calls.push([path, text]);
      if (fail) throw new Error("locked");
    };
    const a = new Autosaver({ save, onError: () => {} });
    a.change("A", "1");
    await vi.advanceTimersByTimeAsync(500);
    fail = false;
    a.change("A", "12");
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([
      ["A", "1"],
      ["A", "12"],
    ]);
    expect(a.hasPending()).toBe(false);
  });

  it("flush saves every page with unsaved text", async () => {
    const s = controlledSave();
    const a = new Autosaver({ save: s.save });
    a.change("A", "a");
    a.change("B", "b"); // starts saving A
    let done = false;
    const f = a.flush().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.calls.map((c) => c[0]).sort()).toEqual(["A", "B"]);
    s.pending[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    s.pending[1].resolve();
    await f;
    expect(a.hasPending()).toBe(false);
  });
});
