import { describe, expect, it } from "vitest";
import {
  DEVICES_DIR,
  classifyRepo,
  deviceEntryDue,
  deviceEntryPath,
  importFolderName,
  newDeviceId,
  parseDeviceEntry,
  planImport,
  serializeDeviceEntry,
} from "../src/core/second-device";

describe("classifyRepo", () => {
  it("knows a repo another device already uses by its device entries", () => {
    expect(classifyRepo([".notes-editor/settings.json", `${DEVICES_DIR}/abc.json`, "Home.md"])).toBe("existing");
    expect(classifyRepo([`${DEVICES_DIR}/abc.json`])).toBe("existing");
  });

  it("treats an empty repo, or one with only the template, as fresh", () => {
    expect(classifyRepo([])).toBe("fresh");
    expect(classifyRepo(["image.png", ".github/workflows/x.yml"])).toBe("fresh");
    expect(classifyRepo([".notes-editor/settings.json", "Welcome.md", "Welcome/Toggles.md", "NOTES-FORMAT.md"])).toBe("fresh");
  });

  it("flags markdown the app didn't make, so it can ask before touching anything", () => {
    expect(classifyRepo(["README.md", "docs/plan.md"])).toBe("foreign");
  });
});

describe("device entries", () => {
  const entry = { name: "Office PC", platform: "windows" as const, lastSync: "2026-12-06T10:00:00.000Z" };

  it("live in .notes-editor/devices/<id>.json and read back", () => {
    expect(deviceEntryPath("k3j2")).toBe(".notes-editor/devices/k3j2.json");
    expect(parseDeviceEntry(serializeDeviceEntry(entry))).toEqual(entry);
    expect(parseDeviceEntry("{")).toBe(null);
    expect(parseDeviceEntry(JSON.stringify({ ...entry, platform: "mac" }))).toBe(null);
    expect(parseDeviceEntry(null)).toBe(null);
  });

  it("get a random 12-character id", () => {
    const id = newDeviceId();
    expect(id).toMatch(/^[a-z0-9]{12}$/);
    expect(newDeviceId(() => 0)).toBe("aaaaaaaaaaaa");
  });

  it("are rewritten at most once a day, so they don't add a commit to every sync", () => {
    expect(deviceEntryDue(null, new Date("2026-12-06T12:00:00.000Z"))).toBe(true);
    expect(deviceEntryDue(entry, new Date("2026-12-06T23:00:00.000Z"))).toBe(false);
    expect(deviceEntryDue(entry, new Date("2026-12-07T00:30:00.000Z"))).toBe(true);
  });
});

describe("importing this device's notes into a separate folder", () => {
  it("names the folder after the device, avoiding taken names and characters files can't have", () => {
    expect(importFolderName("Office PC", ["Home", "Work"])).toBe("Imported from Office PC");
    expect(importFolderName("Office PC", ["imported from office pc"])).toBe("Imported from Office PC (2)");
    expect(importFolderName("PC: home/2", [])).toBe("Imported from PC- home-2");
    expect(importFolderName("  ", [])).toBe("Imported from this device");
  });

  it("moves every page, children included, under that folder and leaves other files alone", () => {
    expect(planImport(["Work.md", "Work/Week.md", "Home.md", "pic.png", ".notes-editor/settings.json"], "Imported from PC")).toEqual([
      { from: "Home.md", to: "Imported from PC/Home.md" },
      { from: "Work.md", to: "Imported from PC/Work.md" },
      { from: "Work/Week.md", to: "Imported from PC/Work/Week.md" },
    ]);
  });
});
