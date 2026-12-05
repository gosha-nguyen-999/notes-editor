import { describe, expect, it } from "vitest";
import { SETTINGS_PATH, defaultSettings, parseSettings, serializeSettings } from "../src/core/settings";

describe("settings file", () => {
  it("lives in the notes repo's .notes-editor folder", () => {
    expect(SETTINGS_PATH).toBe(".notes-editor/settings.json");
  });

  it("gives defaults, without warnings, when the file is missing or empty", () => {
    const d = { version: 1, notesFolder: "", listIndent: 2, captureFolder: "Inbox", shortcuts: { desktop: {}, android: {} } };
    expect(defaultSettings()).toEqual(d);
    expect(parseSettings(null)).toEqual({ settings: d, warnings: [] });
    expect(parseSettings("  ")).toEqual({ settings: d, warnings: [] });
    expect(parseSettings("{}")).toEqual({ settings: d, warnings: [] });
  });

  it("reads every field", () => {
    const text = JSON.stringify({
      version: 1,
      notesFolder: "notes/",
      listIndent: 4,
      captureFolder: "Work\\Inbox",
      shortcuts: { desktop: { bold: "Ctrl+Shift+B", italic: null }, android: { sync: "Alt+S" } },
    });
    expect(parseSettings(text)).toEqual({
      settings: {
        version: 1,
        notesFolder: "notes",
        listIndent: 4,
        captureFolder: "Work/Inbox",
        shortcuts: { desktop: { bold: "Ctrl+Shift+B", italic: null }, android: { sync: "Alt+S" } },
      },
      warnings: [],
    });
  });

  it("falls back to defaults with a warning when the file is broken", () => {
    const r = parseSettings("{ not json");
    expect(r.settings).toEqual(defaultSettings());
    expect(r.warnings).toHaveLength(1);
    expect(parseSettings("[1,2]").warnings).toHaveLength(1);
  });

  it("keeps the good fields and warns about each bad one", () => {
    const r = parseSettings(
      JSON.stringify({ listIndent: 3, captureFolder: "../outside", notesFolder: 5, shortcuts: { desktop: { bold: 7, italic: "Alt+I" } } }),
    );
    expect(r.settings.listIndent).toBe(2);
    expect(r.settings.captureFolder).toBe("Inbox");
    expect(r.settings.notesFolder).toBe("");
    expect(r.settings.shortcuts.desktop).toEqual({ italic: "Alt+I" });
    expect(r.warnings).toHaveLength(4);
  });

  it("reads a newer version as far as it can, with a warning", () => {
    const r = parseSettings(JSON.stringify({ version: 2, listIndent: 4 }));
    expect(r.settings.listIndent).toBe(4);
    expect(r.warnings).toHaveLength(1);
  });

  it("writes readable JSON that reads back the same", () => {
    const s = { ...defaultSettings(), listIndent: 4 as const, shortcuts: { desktop: { bold: null }, android: {} } };
    const text = serializeSettings(s);
    expect(text.endsWith("\n")).toBe(true);
    expect(text).toContain('\n  "listIndent": 4');
    expect(parseSettings(text)).toEqual({ settings: s, warnings: [] });
  });
});
