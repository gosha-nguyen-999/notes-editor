import { describe, expect, it } from "vitest";
import type { FileSystem } from "../src/core/fs";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { emptySyncState, type SyncState } from "../src/core/sync-plan";
import { SyncStore } from "../src/core/sync-store";

const sha = (c: string) => c.repeat(40).slice(0, 40);

describe("SyncStore", () => {
  it("loads an empty state when sync-state.json does not exist yet", async () => {
    const store = new SyncStore(new MemoryFileSystem());
    expect(await store.load("main")).toEqual(emptySyncState("main"));
    expect(await store.readBase("Home.md")).toBe(null);
  });

  it("commits base copies and sync-state.json, and reads them back", async () => {
    const fs = new MemoryFileSystem();
    const store = new SyncStore(fs);

    const state: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("a"),
      files: {
        "Home.md": sha("1"),
        "Work/Week 2.md": sha("2"),
        ".notes-editor/settings.json": sha("3"),
      },
    };

    await store.commit(state, {
      "Home.md": "# Home\n",
      "Work/Week 2.md": "# Week 2\n",
      ".notes-editor/settings.json": "{}\n",
    });

    expect(await store.load("main")).toEqual(state);
    expect(await store.readBase("Home.md")).toBe("# Home\n");
    expect(await store.readBase("Work/Week 2.md")).toBe("# Week 2\n");
    expect(await store.readBase(".notes-editor/settings.json")).toBe("{}\n");
  });

  it("deletes base copies passed as null and tidies empty parent folders", async () => {
    const fs = new MemoryFileSystem();
    const store = new SyncStore(fs);

    const state1: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("a"),
      files: { "Work/Sub/Page.md": sha("1") },
    };
    await store.commit(state1, { "Work/Sub/Page.md": "hello" });
    expect(await store.readBase("Work/Sub/Page.md")).toBe("hello");

    const state2: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("b"),
      files: {},
    };
    await store.commit(state2, { "Work/Sub/Page.md": null });

    expect(await store.readBase("Work/Sub/Page.md")).toBe(null);
    expect(await fs.exists("sync-base/Work/Sub")).toBe(null);
    expect(await fs.exists("sync-base/Work")).toBe(null);
    expect(await fs.exists("sync-base")).toBe(null);
  });

  it("returns empty state when branch changes, and null when sync-state.json is damaged", async () => {
    const fs = new MemoryFileSystem();
    const store = new SyncStore(fs);

    const state: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("a"),
      files: { "Home.md": sha("1") },
    };
    await store.commit(state, { "Home.md": "hi" });
    expect(await store.load("notes")).toEqual(emptySyncState("notes"));

    await fs.writeText("sync-state.json", "{ broken");
    expect(await store.load("main")).toBe(null);
  });

  it("writes base copies before sync-state.json so a crash leaves the previous state intact", async () => {
    const inner = new MemoryFileSystem();
    const writes: string[] = [];
    let failOnState = false;

    const fs: FileSystem = {
      list: (p) => inner.list(p),
      exists: (p) => inner.exists(p),
      readText: (p) => inner.readText(p),
      writeText: async (p, text) => {
        writes.push(p);
        if (failOnState && p === "sync-state.json") {
          throw new Error("simulated crash before state commit");
        }
        await inner.writeText(p, text);
      },
      rename: (a, b) => inner.rename(a, b),
      remove: (p) => inner.remove(p),
    };

    const store = new SyncStore(fs);
    const state1: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("1"),
      files: { "Home.md": sha("a") },
    };
    await store.commit(state1, { "Home.md": "v1" });
    expect(writes).toEqual(["sync-base/Home.md", "sync-state.json"]);

    writes.length = 0;
    failOnState = true;
    const state2: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("2"),
      files: { "Home.md": sha("b") },
    };
    await expect(store.commit(state2, { "Home.md": "v2" })).rejects.toThrow(
      "simulated crash",
    );

    // Base copy was written first, and the previous sync-state.json stayed intact.
    expect(writes).toEqual(["sync-base/Home.md", "sync-state.json"]);
    expect(await store.load("main")).toEqual(state1);
  });

  it("refuses invalid or traversal paths", async () => {
    const store = new SyncStore(new MemoryFileSystem());
    expect(await store.readBase("../notes/secret.md")).toBe(null);
    await expect(
      store.commit(emptySyncState("main"), { "../escape.md": "nope" }),
    ).rejects.toThrow();
  });

  it("setBase updates one file's SHA and base copy while keeping commit null", async () => {
    const fs = new MemoryFileSystem();
    const store = new SyncStore(fs);

    const initial: SyncState = {
      version: 1,
      branch: "main",
      commit: sha("a"),
      files: {
        "Home.md": sha("1"),
        "Work/Plan.md": sha("2"),
      },
    };
    await store.commit(initial, {
      "Home.md": "home",
      "Work/Plan.md": "old base",
    });

    await store.setBase("main", "Work/Plan.md", sha("3"), "remote text");

    expect(await store.load("main")).toEqual({
      version: 1,
      branch: "main",
      commit: null,
      files: {
        "Home.md": sha("1"),
        "Work/Plan.md": sha("3"),
      },
    });
    expect(await store.readBase("Work/Plan.md")).toBe("remote text");
    expect(await store.readBase("Home.md")).toBe("home");

    await expect(
      store.setBase("main", "../escape.md", sha("4"), "bad"),
    ).rejects.toThrow();

    await fs.writeText("sync-state.json", "{ broken");
    await expect(
      store.setBase("main", "Work/Plan.md", sha("4"), "text"),
    ).rejects.toThrow();
  });
});
