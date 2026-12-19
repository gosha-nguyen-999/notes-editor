/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import pageTreeSrc from "../src/ui/PageTree.tsx?raw";
import quickSwitcherSrc from "../src/ui/QuickSwitcher.tsx?raw";
import searchPanelSrc from "../src/ui/SearchPanel.tsx?raw";
import appSrc from "../src/ui/App.tsx?raw";
import { MemoryFileSystem } from "../src/core/memory-fs";
import type { TreeNode } from "../src/core/pages";
import {
  copyPageIconsInside,
  EMOJI_CATALOG,
  emptyPageIcons,
  filterIconCatalog,
  forgetPageIconsInside,
  getPageIcon,
  isSvgIcon,
  PAGE_ICONS_PATH,
  PageIconsStore,
  parsePageIcons,
  prunePageIconsToTree,
  remapPageIconsInside,
  serializePageIcons,
  setPageIcon,
  SVG_ICON_CATALOG,
  svgIconId,
} from "../src/core/page-icons";

describe("page-icons core (Task 069)", () => {
  it("parses, serializes with sorted keys, and tolerates missing or broken JSON", () => {
    expect(PAGE_ICONS_PATH).toBe(".notes-editor/icons.json");
    expect(parsePageIcons(null)).toEqual(emptyPageIcons());
    expect(parsePageIcons("")).toEqual(emptyPageIcons());
    expect(parsePageIcons("{not json")).toEqual(emptyPageIcons());
    expect(parsePageIcons("[]")).toEqual(emptyPageIcons());

    let data = emptyPageIcons();
    data = setPageIcon(data, "Work/Plan", "📅");
    data = setPageIcon(data, "Alpha", "svg:book");
    expect(getPageIcon(data, "Work/Plan")).toBe("📅");
    expect(getPageIcon(data, "Alpha")).toBe("svg:book");
    expect(getPageIcon(data, "Missing")).toBeNull();

    const json = serializePageIcons(data);
    expect(json.indexOf('"Alpha"')).toBeLessThan(json.indexOf('"Work/Plan"'));
    expect(parsePageIcons(json)).toEqual(data);

    // Removing an icon is immutable and drops the key
    const removed = setPageIcon(data, "Alpha", null);
    expect(getPageIcon(removed, "Alpha")).toBeNull();
    expect(getPageIcon(data, "Alpha")).toBe("svg:book");
  });

  it("remaps, copies, forgets, and prunes icons across rename/move/duplicate/delete", () => {
    let data = emptyPageIcons();
    data = setPageIcon(data, "Work", "svg:folder");
    data = setPageIcon(data, "Work/Week 1", "📅");
    data = setPageIcon(data, "Workshop", "🔧");

    // Rename/move remaps exact subtree only (not prefix-similar Workshop)
    const remapped = remapPageIconsInside(data, "Work", "Archive/Work");
    expect(remapped.icons).toEqual({
      "Archive/Work": "svg:folder",
      "Archive/Work/Week 1": "📅",
      Workshop: "🔧",
    });

    // Duplicate with sub-pages copies icons to new paths while preserving originals
    const dupWithSub = copyPageIconsInside(data, "Work", "Work Copy", true);
    expect(dupWithSub.icons["Work"]).toBe("svg:folder");
    expect(dupWithSub.icons["Work Copy"]).toBe("svg:folder");
    expect(dupWithSub.icons["Work Copy/Week 1"]).toBe("📅");

    // Duplicate single page only copies the page itself
    const dupSingle = copyPageIconsInside(data, "Work", "Work Solo", false);
    expect(dupSingle.icons["Work Solo"]).toBe("svg:folder");
    expect(dupSingle.icons["Work Solo/Week 1"]).toBeUndefined();

    // Forget removes subtree only
    const forgotten = forgetPageIconsInside(data, "Work");
    expect(forgotten.icons).toEqual({ Workshop: "🔧" });

    // Prune drops paths no longer in the tree
    const tree: TreeNode[] = [
      { name: "Work", path: "Work", hasFile: true, children: [] },
    ];
    expect(prunePageIconsToTree(data, tree).icons).toEqual({
      Work: "svg:folder",
    });
  });

  it("provides curated emoji & monochrome SVG catalogs, validation, filtering, and store round-trip", async () => {
    expect(SVG_ICON_CATALOG.length).toBeGreaterThanOrEqual(20);
    expect(EMOJI_CATALOG.length).toBeGreaterThanOrEqual(30);

    expect(isSvgIcon("svg:book")).toBe(true);
    expect(svgIconId("svg:book")).toBe("book");
    expect(isSvgIcon("svg:does-not-exist")).toBe(false);
    expect(svgIconId("svg:does-not-exist")).toBeNull();
    expect(isSvgIcon("📅")).toBe(false);
    expect(svgIconId("📅")).toBeNull();

    const filtered = filterIconCatalog("book");
    expect(filtered.svgs.some((s) => s.id === "book")).toBe(true);
    expect(filterIconCatalog("").svgs).toHaveLength(SVG_ICON_CATALOG.length);
    expect(filterIconCatalog("").emojis).toHaveLength(EMOJI_CATALOG.length);

    const fs = new MemoryFileSystem();
    const store = new PageIconsStore(fs);
    expect(await store.load()).toEqual(emptyPageIcons());

    const saved = setPageIcon(emptyPageIcons(), "Home", "svg:home");
    await store.save(saved);
    expect(await store.load()).toEqual(saved);
  });
});

describe("Note icons UI wiring (Task 069)", () => {
  it("renders PageIcon in PageTree, QuickSwitcher, SearchPanel and manages PageIconsStore + IconPicker in App.tsx", () => {
    expect(pageTreeSrc).toContain("PageIcon");
    expect(quickSwitcherSrc).toContain("PageIcon");
    expect(searchPanelSrc).toContain("PageIcon");
    expect(appSrc).toContain("PageIconsStore");
    expect(appSrc).toContain("IconPicker");
    expect(appSrc).toContain("remapPageIconsInside");
    expect(appSrc).toContain("forgetPageIconsInside");
  });
});
