import { describe, expect, it } from "vitest";
import { COMMANDS, RESERVED_KEYS, keyFromEvent, normalizeKey, resolveShortcuts, type KeyInput } from "../src/core/shortcuts";

const ev = (code: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  altGraph: false,
  ...mods,
});

describe("COMMANDS", () => {
  it("has the shortcuts from DECISIONS.md as defaults, with unique ids and keys", () => {
    const byId = Object.fromEntries(COMMANDS.map((c) => [c.id, c.key]));
    expect(byId).toMatchObject({
      bold: "Ctrl+B",
      italic: "Ctrl+I",
      strike: "Ctrl+Shift+X",
      link: "Ctrl+K",
      checkbox: "Ctrl+Enter",
      heading1: "Ctrl+Alt+1",
      normalText: "Ctrl+Alt+0",
      numberedList: "Ctrl+Shift+7",
      toggle: "Ctrl+Shift+.",
      pastePlain: "Ctrl+Shift+V",
      switcher: "Ctrl+P",
      searchAll: "Ctrl+Shift+F",
      newPage: "Alt+N",
      newChildPage: "Alt+Shift+N",
      capture: "Ctrl+Alt+N",
      back: "Alt+[",
      forward: "Alt+]",
      sync: "Ctrl+S",
      insertDate: "Alt+D",
      cheatSheet: "Ctrl+/",
      find: "Ctrl+F",
      replace: "Ctrl+H",
    });
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    const keys = COMMANDS.map((c) => c.key).filter((k) => k !== null);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(normalizeKey(k!)).toBe(k);
  });
});

describe("normalizeKey", () => {
  it("writes modifiers in the order Ctrl, Alt, Shift, with the key last", () => {
    expect(normalizeKey("shift+ctrl+x")).toBe("Ctrl+Shift+X");
    expect(normalizeKey(" Alt + [ ")).toBe("Alt+[");
    expect(normalizeKey("ctrl+alt+shift+f12")).toBe("Ctrl+Alt+Shift+F12");
    expect(normalizeKey("Mod+Enter")).toBe("Ctrl+Enter");
    expect(normalizeKey("ctrl+up")).toBe("Ctrl+Up");
  });

  it("accepts F-keys alone but other keys only with Ctrl or Alt", () => {
    expect(normalizeKey("F3")).toBe("F3");
    expect(normalizeKey("Shift+F3")).toBe("Shift+F3");
    expect(normalizeKey("B")).toBe(null);
    expect(normalizeKey("Shift+B")).toBe(null);
  });

  it("rejects nonsense", () => {
    for (const bad of ["", "Ctrl+", "Ctrl+Ctrl+B", "Ctrl+B+C", "Ctrl+Banana", "Hyper+B", "Ctrl"]) {
      expect(normalizeKey(bad)).toBe(null);
    }
  });
});

describe("keyFromEvent", () => {
  it("names the physical key, so keyboard layouts don't matter", () => {
    expect(keyFromEvent(ev("KeyB", { ctrlKey: true }))).toBe("Ctrl+B");
    expect(keyFromEvent(ev("Digit7", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+7");
    expect(keyFromEvent(ev("BracketLeft", { altKey: true }))).toBe("Alt+[");
    expect(keyFromEvent(ev("Period", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+.");
    expect(keyFromEvent(ev("Slash", { ctrlKey: true }))).toBe("Ctrl+/");
    expect(keyFromEvent(ev("ArrowUp", { altKey: true }))).toBe("Alt+Up");
    expect(keyFromEvent(ev("NumpadEnter", { ctrlKey: true }))).toBe("Ctrl+Enter");
    expect(keyFromEvent(ev("F3"))).toBe("F3");
  });

  it("treats Cmd as Ctrl", () => {
    expect(keyFromEvent(ev("KeyK", { metaKey: true }))).toBe("Ctrl+K");
  });

  it("ignores AltGr, which Windows reports as Ctrl+Alt, and lone modifier keys", () => {
    expect(keyFromEvent(ev("Digit2", { ctrlKey: true, altKey: true, altGraph: true }))).toBe(null);
    expect(keyFromEvent(ev("ShiftLeft", { shiftKey: true }))).toBe(null);
    expect(keyFromEvent(ev("ControlLeft", { ctrlKey: true }))).toBe(null);
  });
});

describe("resolveShortcuts", () => {
  it("gives the defaults with no overrides", () => {
    const r = resolveShortcuts({}, "desktop");
    expect(r.byCommand.bold).toBe("Ctrl+B");
    expect(r.byKey.get("Ctrl+B")).toBe("bold");
    expect(r.byKey.size).toBe(COMMANDS.length);
    expect(r.problems).toEqual([]);
  });

  it("leaves Windows-only commands out on Android", () => {
    const r = resolveShortcuts({}, "android");
    expect("capture" in r.byCommand).toBe(false);
    expect(r.byKey.has("Ctrl+Alt+N")).toBe(false);
  });

  it("applies overrides and turns a command off with null or an empty string", () => {
    const r = resolveShortcuts({ bold: "ctrl+shift+b", italic: null, strike: "" }, "desktop");
    expect(r.byCommand).toMatchObject({ bold: "Ctrl+Shift+B", italic: null, strike: null });
    expect(r.byKey.get("Ctrl+Shift+B")).toBe("bold");
    expect(r.byKey.has("Ctrl+B")).toBe(false);
    expect(r.byKey.has("Ctrl+I")).toBe(false);
    expect(r.problems).toEqual([]);
  });

  it("lets a user key win over another command's default, reporting the clash", () => {
    const r = resolveShortcuts({ sync: "Ctrl+B" }, "desktop");
    expect(r.byKey.get("Ctrl+B")).toBe("sync");
    expect(r.byCommand.bold).toBe(null);
    expect(r.problems).toEqual([{ command: "bold", value: "Ctrl+B", reason: "clash", other: "sync" }]);
  });

  it("between two user keys, the command listed first keeps it", () => {
    const r = resolveShortcuts({ sync: "Alt+X", bold: "alt+x" }, "desktop");
    expect(r.byKey.get("Alt+X")).toBe("bold");
    expect(r.byCommand.sync).toBe(null);
    expect(r.problems).toEqual([{ command: "sync", value: "Alt+X", reason: "clash", other: "bold" }]);
  });

  it("keeps the default for invalid or reserved values and reports unknown commands", () => {
    const r = resolveShortcuts({ bold: "Ctrl+Banana", italic: "ctrl+c", nope: "Alt+Q" }, "desktop");
    expect(r.byCommand.bold).toBe("Ctrl+B");
    expect(r.byCommand.italic).toBe("Ctrl+I");
    expect(r.problems).toEqual([
      { command: "bold", value: "Ctrl+Banana", reason: "invalid" },
      { command: "italic", value: "ctrl+c", reason: "reserved" },
      { command: "nope", value: "Alt+Q", reason: "unknown-command" },
    ]);
    expect(RESERVED_KEYS).toContain("Ctrl+Z");
  });

  it("lets a turned-off command free its key for another one", () => {
    const r = resolveShortcuts({ bold: null, sync: "Ctrl+B" }, "desktop");
    expect(r.byKey.get("Ctrl+B")).toBe("sync");
    expect(r.problems).toEqual([]);
  });
});
