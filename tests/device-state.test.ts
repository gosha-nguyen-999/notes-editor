import { describe, expect, it } from "vitest";
import {
  DeviceStateStore,
  MAX_PLACES,
  emptyDeviceState,
  forgetInside,
  parseDeviceState,
  placeOf,
  pruneToTree,
  remapInside,
  rememberPlace,
  serializeDeviceState,
  setExpanded,
  setLastPage,
  type DeviceState,
} from "../src/core/device-state";
import { MemoryFileSystem } from "../src/core/memory-fs";
import type { TreeNode } from "../src/core/pages";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

const state = (over: Partial<DeviceState> = {}): DeviceState => ({ ...emptyDeviceState(), ...over });

describe("emptyDeviceState / parse / serialize", () => {
  it("starts empty", () => {
    expect(emptyDeviceState()).toEqual({ version: 1, lastPage: null, expanded: [], places: [] });
  });

  it("round-trips through JSON", () => {
    const s = state({
      lastPage: "Work/Week 2",
      expanded: ["Work"],
      places: [{ path: "Work/Week 2", cursor: 12, scrollTop: 340 }],
    });
    expect(parseDeviceState(serializeDeviceState(s))).toEqual(s);
  });

  it("gives an empty state for a missing, broken or wrong file", () => {
    expect(parseDeviceState(null)).toEqual(emptyDeviceState());
    expect(parseDeviceState("")).toEqual(emptyDeviceState());
    expect(parseDeviceState("{oops")).toEqual(emptyDeviceState());
    expect(parseDeviceState("[]")).toEqual(emptyDeviceState());
    expect(parseDeviceState('"text"')).toEqual(emptyDeviceState());
  });

  it("keeps the good parts and drops bad entries", () => {
    const text = JSON.stringify({
      version: 1,
      lastPage: 42,
      expanded: ["Work", 7, "", "Work", "Archive"],
      places: [
        { path: "A", cursor: 3, scrollTop: 10 },
        { path: "B", cursor: -1, scrollTop: 0 },
        { path: "C", cursor: 1.5, scrollTop: 0 },
        { path: "", cursor: 0, scrollTop: 0 },
        { path: "A", cursor: 9, scrollTop: 9 },
        { path: "D", cursor: 0, scrollTop: -5 },
        "junk",
        { path: "E", cursor: 4 },
      ],
      extra: true,
    });
    expect(parseDeviceState(text)).toEqual({
      version: 1,
      lastPage: null,
      expanded: ["Work", "Archive"],
      places: [
        { path: "A", cursor: 3, scrollTop: 10 },
        { path: "D", cursor: 0, scrollTop: 0 },
        { path: "E", cursor: 4, scrollTop: 0 },
      ],
    });
  });

  it("keeps at most MAX_PLACES places when reading", () => {
    expect(MAX_PLACES).toBe(200);
    const places = Array.from({ length: 250 }, (_, i) => ({ path: `P${i}`, cursor: i, scrollTop: 0 }));
    const s = parseDeviceState(JSON.stringify({ version: 1, lastPage: null, expanded: [], places }));
    expect(s.places).toHaveLength(200);
    expect(s.places[0].path).toBe("P0");
    expect(s.places[199].path).toBe("P199");
  });
});

describe("small updates (all return a new state)", () => {
  it("setLastPage and setExpanded", () => {
    const s = state();
    const a = setLastPage(s, "Work");
    expect(a.lastPage).toBe("Work");
    expect(s.lastPage).toBe(null);
    expect(setLastPage(a, null).lastPage).toBe(null);

    const b = setExpanded(s, new Set(["Work", "Archive"]));
    expect([...b.expanded].sort()).toEqual(["Archive", "Work"]);
    expect(s.expanded).toEqual([]);
  });

  it("rememberPlace puts the page first, replacing its old place", () => {
    let s = state();
    s = rememberPlace(s, "A", { cursor: 1, scrollTop: 0 });
    s = rememberPlace(s, "B", { cursor: 2, scrollTop: 20 });
    s = rememberPlace(s, "A", { cursor: 5, scrollTop: 50 });
    expect(s.places).toEqual([
      { path: "A", cursor: 5, scrollTop: 50 },
      { path: "B", cursor: 2, scrollTop: 20 },
    ]);
  });

  it("rememberPlace drops the oldest beyond MAX_PLACES", () => {
    let s = state();
    for (let i = 0; i < MAX_PLACES + 5; i++) s = rememberPlace(s, `P${i}`, { cursor: i, scrollTop: 0 });
    expect(s.places).toHaveLength(MAX_PLACES);
    expect(s.places[0].path).toBe(`P${MAX_PLACES + 4}`);
    expect(s.places.some((p) => p.path === "P4")).toBe(false);
    expect(s.places.some((p) => p.path === "P5")).toBe(true);
  });

  it("placeOf finds a page's place or gives null", () => {
    const s = rememberPlace(state(), "A", { cursor: 7, scrollTop: 70 });
    expect(placeOf(s, "A")).toEqual({ cursor: 7, scrollTop: 70 });
    expect(placeOf(s, "B")).toBe(null);
  });
});

describe("keeping paths right", () => {
  const s = state({
    lastPage: "Work/Week 2",
    expanded: ["Work", "Work/Week 2", "Workshop"],
    places: [
      { path: "Work/Week 2", cursor: 1, scrollTop: 0 },
      { path: "Workshop", cursor: 2, scrollTop: 0 },
      { path: "Work", cursor: 3, scrollTop: 0 },
    ],
  });

  it("remapInside follows a rename or move of a page and the pages below it", () => {
    expect(remapInside(s, "Work", "Job")).toEqual({
      version: 1,
      lastPage: "Job/Week 2",
      expanded: ["Job", "Job/Week 2", "Workshop"],
      places: [
        { path: "Job/Week 2", cursor: 1, scrollTop: 0 },
        { path: "Workshop", cursor: 2, scrollTop: 0 },
        { path: "Job", cursor: 3, scrollTop: 0 },
      ],
    });
  });

  it("forgetInside drops a deleted page and the pages below it", () => {
    expect(forgetInside(s, "Work")).toEqual({
      version: 1,
      lastPage: null,
      expanded: ["Workshop"],
      places: [{ path: "Workshop", cursor: 2, scrollTop: 0 }],
    });
  });

  it("pruneToTree drops paths that are not pages any more", () => {
    const tree = [node("Work", [node("Work/Week 10")]), node("Workshop")];
    expect(pruneToTree(s, tree)).toEqual({
      version: 1,
      lastPage: null,
      expanded: ["Work", "Workshop"],
      places: [
        { path: "Workshop", cursor: 2, scrollTop: 0 },
        { path: "Work", cursor: 3, scrollTop: 0 },
      ],
    });
  });

  it("pruneToTree keeps a last page that still exists", () => {
    const tree = [node("Work", [node("Work/Week 2")])];
    expect(pruneToTree(s, tree).lastPage).toBe("Work/Week 2");
  });
});

describe("DeviceStateStore", () => {
  it("loads an empty state when there is no file", async () => {
    const fs = new MemoryFileSystem();
    expect(await new DeviceStateStore(fs).load()).toEqual(emptyDeviceState());
  });

  it("saves to device-state.json and loads it back", async () => {
    const fs = new MemoryFileSystem();
    const store = new DeviceStateStore(fs);
    const s = setLastPage(emptyDeviceState(), "Work");
    await store.save(s);
    expect(Object.keys(fs.snapshot())).toEqual(["device-state.json"]);
    expect(await new DeviceStateStore(fs).load()).toEqual(s);
  });

  it("loads an empty state from a broken file without throwing", async () => {
    const fs = new MemoryFileSystem({ "device-state.json": "{broken" });
    expect(await new DeviceStateStore(fs).load()).toEqual(emptyDeviceState());
  });
});
