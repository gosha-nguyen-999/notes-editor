import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import {
  emptySyncState,
  gitBlobSha,
  type ShaMap,
  type SyncState,
} from "../src/core/sync-plan";
import {
  runSync,
  summarizeDeletingPages,
  type MergeFn,
  type Remote,
  type RemoteHead,
  type SyncStoreLike,
  type TreeChange,
} from "../src/core/sync-run";

const noopMerge: MergeFn = (_b, l) => l;

class MinimalRemote implements Remote {
  private files: ShaMap;
  private readonly commitId = "a".repeat(40);
  private readonly treeId = "b".repeat(40);

  constructor(files: ShaMap) {
    this.files = { ...files };
  }

  async getHead(): Promise<RemoteHead | null> {
    return { commit: this.commitId, tree: this.treeId };
  }
  async getFiles(): Promise<ShaMap> {
    return { ...this.files };
  }
  async getBlob(): Promise<string> {
    return "";
  }
  async createBlob(text: string): Promise<string> {
    return gitBlobSha(text);
  }
  async createTree(_baseTree: string, _changes: TreeChange[]): Promise<string> {
    return this.treeId;
  }
  async createCommit(): Promise<string> {
    return this.commitId;
  }
  async updateRef(): Promise<boolean> {
    return true;
  }
  async createFirstFile(): Promise<void> {}
}

class MemorySyncStore implements SyncStoreLike {
  state: SyncState;
  constructor(state: SyncState) {
    this.state = state;
  }
  async load(): Promise<SyncState | null> {
    return this.state;
  }
  async readBase(): Promise<string | null> {
    return null;
  }
  async commit(s: SyncState): Promise<void> {
    this.state = s;
  }
}

describe("mass-delete details in runSync", () => {
  it("returns sorted deletingPages (without .md) and uploadingCount when mass-delete triggers", async () => {
    const fs = new MemoryFileSystem();
    const baseFiles: ShaMap = {};

    // 12 previously synced pages across two folders + top level
    const remotePaths = [
      "Home.md",
      "Keep.md",
      "Work/Plan.md",
      "Work/Notes.md",
      ...Array.from({ length: 8 }, (_, i) => `Imported from Notion/Page ${i + 1}.md`),
    ];
    for (const p of remotePaths) {
      baseFiles[p] = await gitBlobSha(`content of ${p}`);
    }

    // Locally: Keep.md stays, 11 others deleted (triggers mass-delete), plus 3 new pages added
    await fs.writeText("Keep.md", "content of Keep.md");
    await fs.writeText("Renamed/New 1.md", "new 1");
    await fs.writeText("Renamed/New 2.md", "new 2");
    await fs.writeText("Renamed/New 3.md", "new 3");

    const remote = new MinimalRemote(baseFiles);
    const store = new MemorySyncStore({
      ...emptySyncState("main"),
      commit: "a".repeat(40),
      files: { ...baseFiles },
    });

    const res = await runSync({
      fs,
      store,
      remote,
      branch: "main",
      merge: noopMerge,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("mass-delete");
      expect(res.uploadingCount).toBe(3);
      expect(res.deletingPages).toEqual([
        "Home",
        "Imported from Notion/Page 1",
        "Imported from Notion/Page 2",
        "Imported from Notion/Page 3",
        "Imported from Notion/Page 4",
        "Imported from Notion/Page 5",
        "Imported from Notion/Page 6",
        "Imported from Notion/Page 7",
        "Imported from Notion/Page 8",
        "Work/Notes",
        "Work/Plan",
      ]);
    }
  });
});

describe("summarizeDeletingPages", () => {
  it("groups by top-level folder and sorts by count descending then folder name ascending", () => {
    const summary = summarizeDeletingPages([
      "Home",
      "Work/Plan",
      "Work/Notes",
      "Archive/Old 1",
      "Archive/Old 2",
      "Imported from Notion/A",
      "Imported from Notion/Sub/B",
      "Imported from Notion/C",
    ]);

    expect(summary).toEqual([
      { folder: "Imported from Notion", count: 3 },
      { folder: "Archive", count: 2 },
      { folder: "Work", count: 2 },
      { folder: "(Top level)", count: 1 },
    ]);
  });

  it("returns an empty array for empty input", () => {
    expect(summarizeDeletingPages([])).toEqual([]);
  });
});
