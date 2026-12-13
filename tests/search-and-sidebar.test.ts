import { describe, expect, it } from "vitest";
import { cleanSnippet, makeSnippet } from "../src/core/search";
import {
  DEFAULT_FAVORITES_SHOWN,
  FAVORITES_PATH,
  FavoritesStore,
  RECENT_LIMIT,
  emptyFavorites,
  forgetFavoritesInside,
  isFavorite,
  parseFavorites,
  pruneFavoritesToTree,
  recentPagesFromPlaces,
  remapFavoritesInside,
  serializeFavorites,
  toggleFavorite,
} from "../src/core/favorites";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
  emptyDeviceState,
  forgetInside,
  parseDeviceState,
  pruneToTree,
  remapInside,
  serializeDeviceState,
  setSidebarWidth,
} from "../src/core/device-state";
import { MemoryFileSystem } from "../src/core/memory-fs";
import type { TreeNode } from "../src/core/pages";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

describe("cleanSnippet", () => {
  it("strips Markdown link URLs while preserving highlight offsets before, inside, and after the link", () => {
    const line = "Read [Google Docs](https://docs.google.com/document/d/123) for details";

    // Match inside the link label
    const m1 = line.indexOf("Google");
    const s1 = cleanSnippet(makeSnippet(line, { from: m1, to: m1 + 6 }));
    expect(s1.text).toBe("Read Google Docs for details");
    expect(s1.text.slice(s1.from, s1.to)).toBe("Google");

    // Match after the link
    const m2 = line.indexOf("details");
    const s2 = cleanSnippet(makeSnippet(line, { from: m2, to: m2 + 7 }));
    expect(s2.text).toBe("Read Google Docs for details");
    expect(s2.text.slice(s2.from, s2.to)).toBe("details");
  });

  it("keeps the URL visible when the matched query is inside the URL itself", () => {
    const line = "Open [Spec](https://example.com/roadmap) soon";
    const from = line.indexOf("roadmap");
    const cleaned = cleanSnippet(makeSnippet(line, { from, to: from + 7 }));
    expect(cleaned.text).toContain("roadmap");
    expect(cleaned.text.slice(cleaned.from, cleaned.to)).toBe("roadmap");
  });

  it("cleans [[Page links]] and local images cleanly", () => {
    const line = "See [[Work/Ideas|My Ideas]] and [[Work/Plan]] and ![Diagram](Home/.assets/d.png) plus ![](Home/.assets/a.png)";
    const from = line.indexOf("My Ideas");
    const cleaned = cleanSnippet({ text: line, from, to: from + 8, line: 1 });
    expect(cleaned.text).toBe("See My Ideas and Plan and Diagram plus [Image]");
    expect(cleaned.text.slice(cleaned.from, cleaned.to)).toBe("My Ideas");
  });

  it("leaves plain text snippets unchanged", () => {
    const raw = { text: "Just plain notes here", from: 5, to: 10, line: 3 };
    expect(cleanSnippet(raw)).toEqual(raw);
  });
});

describe("Synced Favorites & Recent helpers", () => {
  it("uses .notes-editor/favorites.json and expected default limits", () => {
    expect(FAVORITES_PATH).toBe(".notes-editor/favorites.json");
    expect(DEFAULT_FAVORITES_SHOWN).toBe(15);
    expect(RECENT_LIMIT).toBe(10);
  });

  it("parses safely and round-trips through JSON", () => {
    expect(emptyFavorites()).toEqual({ version: 1, paths: [] });
    expect(parseFavorites(null)).toEqual(emptyFavorites());
    expect(parseFavorites("")).toEqual(emptyFavorites());
    expect(parseFavorites("{bad json")).toEqual(emptyFavorites());
    expect(
      parseFavorites(
        JSON.stringify({ version: 1, paths: ["Work", "", 42, "Work", "Home"] }),
      ),
    ).toEqual({ version: 1, paths: ["Work", "Home"] });

    const data = { version: 1 as const, paths: ["Work/Ideas", "Home"] };
    const text = serializeFavorites(data);
    expect(text.endsWith("\n")).toBe(true);
    expect(parseFavorites(text)).toEqual(data);
  });

  it("toggles, remaps, forgets, and prunes favorites without mutating input", () => {
    const tree: TreeNode[] = [
      node("Home"),
      node("Work", [node("Work/Ideas"), node("Work/Plan")]),
    ];

    const s0 = emptyFavorites();
    const s1 = toggleFavorite(s0, "Home");
    const s2 = toggleFavorite(s1, "Work/Ideas");
    expect(s0.paths).toEqual([]);
    expect(s2.paths).toEqual(["Work/Ideas", "Home"]);
    expect(isFavorite(s2, "Work/Ideas")).toBe(true);
    expect(isFavorite(s2, "Work/Plan")).toBe(false);

    // Toggle off
    expect(toggleFavorite(s2, "Home").paths).toEqual(["Work/Ideas"]);

    // Remap on rename/move (including sub-pages)
    const renamed = remapFavoritesInside(
      { version: 1, paths: ["Work", "Work/Ideas", "Home"] },
      "Work",
      "Projects",
    );
    expect(renamed.paths).toEqual(["Projects", "Projects/Ideas", "Home"]);

    // Forget on trash/delete (including sub-pages)
    const forgotten = forgetFavoritesInside(
      { version: 1, paths: ["Work", "Work/Ideas", "Home"] },
      "Work",
    );
    expect(forgotten.paths).toEqual(["Home"]);

    // Prune to existing tree
    const pruned = pruneFavoritesToTree(
      { version: 1, paths: ["Home", "Deleted/Note", "Work/Plan"] },
      tree,
    );
    expect(pruned.paths).toEqual(["Home", "Work/Plan"]);
  });

  it("FavoritesStore loads and saves via FileSystem", async () => {
    const fs = new MemoryFileSystem();
    const store = new FavoritesStore(fs);
    expect(await store.load()).toEqual(emptyFavorites());

    const saved = toggleFavorite(emptyFavorites(), "Work/Ideas");
    await store.save(saved);
    expect(await fs.exists(FAVORITES_PATH)).toBe("file");
    expect(await store.load()).toEqual(saved);
  });

  it("recentPagesFromPlaces returns at most 10 unique existing pages in visit order", () => {
    const tree: TreeNode[] = Array.from({ length: 12 }, (_, i) =>
      node(`Page ${i + 1}`),
    );
    const places = [
      { path: "Deleted" },
      { path: "Page 12" },
      { path: "Page 11" },
      { path: "Page 12" }, // duplicate
      ...Array.from({ length: 10 }, (_, i) => ({ path: `Page ${10 - i}` })),
    ];

    const recent = recentPagesFromPlaces(places, tree);
    expect(recent).toHaveLength(10);
    expect(recent[0]).toBe("Page 12");
    expect(recent[1]).toBe("Page 11");
    expect(recent[9]).toBe("Page 3");
    expect(recentPagesFromPlaces(places, tree, 3)).toEqual([
      "Page 12",
      "Page 11",
      "Page 10",
    ]);
  });
});

describe("Desktop sidebar width in DeviceState", () => {
  it("clamps sidebar width to [200, 480] with default 260", () => {
    expect(DEFAULT_SIDEBAR_WIDTH).toBe(260);
    expect(MIN_SIDEBAR_WIDTH).toBe(200);
    expect(MAX_SIDEBAR_WIDTH).toBe(480);

    expect(clampSidebarWidth(120)).toBe(200);
    expect(clampSidebarWidth(320.6)).toBe(321);
    expect(clampSidebarWidth(900)).toBe(480);
    expect(clampSidebarWidth(Number.NaN)).toBe(260);
  });

  it("persists, resets, and preserves sidebarWidth across device-state updates", () => {
    const base = emptyDeviceState();
    expect("sidebarWidth" in base).toBe(false);

    const wide = setSidebarWidth(base, 340);
    expect(wide.sidebarWidth).toBe(340);
    expect(parseDeviceState(serializeDeviceState(wide)).sidebarWidth).toBe(340);

    // Out-of-range values in JSON are clamped
    expect(
      parseDeviceState(JSON.stringify({ version: 1, sidebarWidth: 999 }))
        .sidebarWidth,
    ).toBe(480);

    // Preserved across remap, forget, prune
    const tree = [node("Home"), node("Projects")];
    expect(remapInside(wide, "Work", "Projects").sidebarWidth).toBe(340);
    expect(forgetInside(wide, "Work").sidebarWidth).toBe(340);
    expect(pruneToTree(wide, tree).sidebarWidth).toBe(340);

    // Reset to default omits sidebarWidth
    const reset = setSidebarWidth(wide, null);
    expect("sidebarWidth" in reset).toBe(false);
  });
});
