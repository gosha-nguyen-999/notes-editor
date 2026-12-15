import { describe, expect, it } from "vitest";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { mergeText } from "../src/core/merge";
import {
  DRIVE_FOLDER_MIME,
  DriveConflictError,
  type DriveFileMeta,
  type DriveRevisionMeta,
  type WorkspaceTreeListing,
} from "../src/core/google-drive";
import {
  FileDriveSyncStore,
  createDriveHistorySource,
  driveRemoteSignature,
  emptyDriveSyncState,
  parseDriveSyncState,
  runDriveSync,
  serializeDriveSyncState,
  type DriveClientLike,
} from "../src/core/gdrive-sync";

const enc = new TextEncoder();
const dec = new TextDecoder();

interface FakeDriveNode {
  id: string;
  name: string;
  mimeType: string;
  parentId: string;
  version: number;
  bytes: Uint8Array;
  trashed: boolean;
  revisions: { id: string; modifiedTime: string; text: string; author: string }[];
}

class FakeDriveClient implements DriveClientLike {
  readonly rootId = "drive-root";
  private seq = 0;
  private nodes = new Map<string, FakeDriveNode>();
  failNextUpdateWithConflict = false;

  private makeId(prefix: string): string {
    return `${prefix}-${++this.seq}`;
  }

  private childByName(parentId: string, name: string): FakeDriveNode | null {
    for (const n of this.nodes.values()) {
      if (!n.trashed && n.parentId === parentId && n.name === name) return n;
    }
    return null;
  }

  private toMeta(n: FakeDriveNode): DriveFileMeta {
    return {
      id: n.id,
      name: n.name,
      mimeType: n.mimeType,
      parents: [n.parentId],
      version: String(n.version),
      md5Checksum: `len-${n.bytes.byteLength}-v${n.version}`,
      modifiedTime: `2026-12-15T00:00:${String(n.version).padStart(2, "0")}Z`,
      trashed: n.trashed,
    };
  }

  async listWorkspaceTree(rootFolderId: string): Promise<WorkspaceTreeListing> {
    const files = new Map<string, DriveFileMeta>();
    const folders = new Map<string, string>();
    const duplicates = new Map<string, DriveFileMeta[]>();

    const walk = (parentId: string, prefix: string) => {
      for (const n of this.nodes.values()) {
        if (n.trashed || n.parentId !== parentId) continue;
        const rel = prefix ? `${prefix}/${n.name}` : n.name;
        if (n.mimeType === DRIVE_FOLDER_MIME) {
          folders.set(rel, n.id);
          walk(n.id, rel);
        } else {
          files.set(rel, this.toMeta(n));
        }
      }
    };
    walk(rootFolderId, "");
    return { files, folders, duplicates };
  }

  async ensureFolderPath(
    rootFolderId: string,
    folderPath: string,
    knownFolders?: Map<string, string>,
  ): Promise<string> {
    const segments = folderPath.split("/").filter(Boolean);
    let parentId = rootFolderId;
    let built = "";
    for (const seg of segments) {
      built = built ? `${built}/${seg}` : seg;
      const cached = knownFolders?.get(built);
      if (cached) {
        parentId = cached;
        continue;
      }
      const existing = this.childByName(parentId, seg);
      if (existing && existing.mimeType === DRIVE_FOLDER_MIME) {
        parentId = existing.id;
      } else {
        const id = this.makeId("folder");
        this.nodes.set(id, {
          id,
          name: seg,
          mimeType: DRIVE_FOLDER_MIME,
          parentId,
          version: 1,
          bytes: new Uint8Array(),
          trashed: false,
          revisions: [],
        });
        parentId = id;
      }
      knownFolders?.set(built, parentId);
    }
    return parentId;
  }

  async uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
  }): Promise<DriveFileMeta> {
    const id = this.makeId("file");
    const copy = new Uint8Array(opts.content);
    const node: FakeDriveNode = {
      id,
      name: opts.name,
      mimeType: opts.mimeType,
      parentId: opts.parentId ?? this.rootId,
      version: 1,
      bytes: copy,
      trashed: false,
      revisions: [
        {
          id: `rev-${id}-1`,
          modifiedTime: "2026-12-15T01:00:00Z",
          text: dec.decode(copy),
          author: "Alice",
        },
      ],
    };
    this.nodes.set(id, node);
    return this.toMeta(node);
  }

  async downloadBytes(fileId: string): Promise<Uint8Array> {
    const n = this.nodes.get(fileId);
    if (!n || n.trashed) throw new Error(`Missing file ${fileId}`);
    return new Uint8Array(n.bytes);
  }

  async updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta> {
    const n = this.nodes.get(opts.fileId);
    if (!n || n.trashed) throw new Error(`Missing file ${opts.fileId}`);
    if (this.failNextUpdateWithConflict) {
      this.failNextUpdateWithConflict = false;
      throw new DriveConflictError(
        opts.fileId,
        opts.expectedVersion,
        String(n.version + 1),
      );
    }
    if (String(n.version) !== opts.expectedVersion) {
      throw new DriveConflictError(
        opts.fileId,
        opts.expectedVersion,
        String(n.version),
      );
    }
    n.version += 1;
    n.bytes = new Uint8Array(opts.content);
    n.revisions.push({
      id: `rev-${n.id}-${n.version}`,
      modifiedTime: `2026-12-15T0${n.version}:00:00Z`,
      text: dec.decode(n.bytes),
      author: "Alice",
    });
    return this.toMeta(n);
  }

  async trashFile(fileId: string): Promise<void> {
    const n = this.nodes.get(fileId);
    if (n) n.trashed = true;
  }

  async listFileRevisions(fileId: string): Promise<DriveRevisionMeta[]> {
    const n = this.nodes.get(fileId);
    if (!n) return [];
    return n.revisions.map((r) => ({
      id: r.id,
      modifiedTime: r.modifiedTime,
      lastModifyingUser: { displayName: r.author },
    }));
  }

  async downloadRevisionText(fileId: string, revisionId: string): Promise<string> {
    const n = this.nodes.get(fileId);
    const rev = n?.revisions.find((r) => r.id === revisionId);
    if (!rev) throw new Error(`Missing revision ${revisionId}`);
    return rev.text;
  }
}

describe("Drive sync state & signature helpers", () => {
  it("serializes and parses DriveSyncState and computes stable signatures", () => {
    const s = emptyDriveSyncState("root-1");
    s.files["Home.md"] = {
      fileId: "f1",
      localSha: "sha1",
      remoteVersion: "2",
      remoteSig: "md5:abc",
    };
    const json = serializeDriveSyncState(s);
    expect(parseDriveSyncState(json, "root-1")).toEqual(s);
    expect(parseDriveSyncState(json, "other-root")).toBe(null);
    expect(parseDriveSyncState("{bad", "root-1")).toBe(null);

    expect(
      driveRemoteSignature({
        id: "f1",
        name: "Home.md",
        mimeType: "text/markdown",
        md5Checksum: "abc",
        version: "2",
      }),
    ).toBe("md5:abc");
  });
});

describe("runDriveSync — two devices, binary assets, merge, conflict & mass-delete", () => {
  it("syncs text & binary assets between two devices and performs clean 3-way merges", async () => {
    const drive = new FakeDriveClient();

    const fs1 = new MemoryFileSystem();
    const dev1 = new MemoryFileSystem();
    const store1 = new FileDriveSyncStore(dev1);

    const fs2 = new MemoryFileSystem();
    const dev2 = new MemoryFileSystem();
    const store2 = new FileDriveSyncStore(dev2);

    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    await fs1.writeText("Work/Plan.md", "line 1\nline 2\nline 3\n");
    await fs1.writeBytes("Work/Plan/.assets/diagram.png", png);

    // Device 1 uploads both text and binary
    const r1 = await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.uploaded.sort()).toEqual([
        "Work/Plan.md",
        "Work/Plan/.assets/diagram.png",
      ]);
    }

    // Device 2 downloads both identically
    const r2 = await runDriveSync({
      fs: fs2,
      store: store2,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(r2.ok).toBe(true);
    expect(await fs2.readText("Work/Plan.md")).toBe("line 1\nline 2\nline 3\n");
    expect(await fs2.readBytes("Work/Plan/.assets/diagram.png")).toEqual(png);

    // Device 1 edits line 1, Device 2 edits line 3 -> clean 3-way merge
    await fs1.writeText("Work/Plan.md", "LINE 1\nline 2\nline 3\n");
    await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });

    await fs2.writeText("Work/Plan.md", "line 1\nline 2\nLINE 3\n");
    const rMerge = await runDriveSync({
      fs: fs2,
      store: store2,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(rMerge.ok).toBe(true);
    if (rMerge.ok) {
      expect(rMerge.merged).toEqual(["Work/Plan.md"]);
      expect(rMerge.conflicts).toEqual([]);
    }
    expect(await fs2.readText("Work/Plan.md")).toBe("LINE 1\nline 2\nLINE 3\n");

    // Device 1 pulls the merged result
    await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(await fs1.readText("Work/Plan.md")).toBe("LINE 1\nline 2\nLINE 3\n");
  });

  it("preserves local file on 3-way conflict and skips on optimistic DriveConflictError", async () => {
    const drive = new FakeDriveClient();
    const fs1 = new MemoryFileSystem();
    const store1 = new FileDriveSyncStore(new MemoryFileSystem());
    const fs2 = new MemoryFileSystem();
    const store2 = new FileDriveSyncStore(new MemoryFileSystem());

    await fs1.writeText("Note.md", "hello\n");
    await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    await runDriveSync({
      fs: fs2,
      store: store2,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });

    // Both edit the same line -> conflict, local preserved
    await fs1.writeText("Note.md", "from device 1\n");
    await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });

    await fs2.writeText("Note.md", "from device 2\n");
    const rConflict = await runDriveSync({
      fs: fs2,
      store: store2,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(rConflict.ok).toBe(true);
    if (rConflict.ok) {
      expect(rConflict.conflicts).toHaveLength(1);
      expect(rConflict.conflicts[0].path).toBe("Note.md");
      expect(rConflict.conflicts[0].remoteText).toBe("from device 1\n");
    }
    expect(await fs2.readText("Note.md")).toBe("from device 2\n");

    // Optimistic version race on Device 1 -> skipped cleanly
    await fs1.writeText("Note.md", "edited again\n");
    drive.failNextUpdateWithConflict = true;
    const rSkip = await runDriveSync({
      fs: fs1,
      store: store1,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(rSkip.ok).toBe(true);
    if (rSkip.ok) {
      expect(rSkip.skipped).toEqual(["Note.md"]);
    }
  });

  it("enforces mass-delete guard with deletingPages & uploadingCount, then allows deletion when confirmed", async () => {
    const drive = new FakeDriveClient();
    const fs = new MemoryFileSystem();
    const store = new FileDriveSyncStore(new MemoryFileSystem());

    for (let i = 1; i <= 12; i++) {
      await fs.writeText(`Folder/P${i}.md`, `page ${i}`);
    }
    await runDriveSync({
      fs,
      store,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });

    // Delete 11 of 12 pages and add 2 new ones
    for (let i = 1; i <= 11; i++) {
      await fs.remove(`Folder/P${i}.md`);
    }
    await fs.writeText("New/A.md", "a");
    await fs.writeText("New/B.md", "b");

    const blocked = await runDriveSync({
      fs,
      store,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error).toBe("mass-delete");
      expect(blocked.deletingPages).toHaveLength(11);
      expect(blocked.uploadingCount).toBe(2);
    }

    // Confirmed mass-delete goes through
    const allowed = await runDriveSync({
      fs,
      store,
      client: drive,
      rootFolderId: drive.rootId,
      merge: mergeText,
      allowMassDelete: true,
    });
    expect(allowed.ok).toBe(true);
    const listing = await drive.listWorkspaceTree(drive.rootId);
    expect([...listing.files.keys()].sort()).toEqual([
      "Folder/P12.md",
      "New/A.md",
      "New/B.md",
    ]);
  });
});

describe("createDriveHistorySource", () => {
  it("lists per-file Drive revisions newest-first and reads revision text", async () => {
    const drive = new FakeDriveClient();
    const uploaded = await drive.uploadFile({
      name: "Notes.md",
      mimeType: "text/markdown",
      content: enc.encode("# Version 1"),
      parentId: drive.rootId,
    });
    await drive.updateFileChecked({
      fileId: uploaded.id,
      mimeType: "text/markdown",
      content: enc.encode("# Version 2"),
      expectedVersion: "1",
    });

    const history = createDriveHistorySource({
      client: drive,
      rootFolderId: drive.rootId,
    });

    const revs = await history.listRevisions("Notes.md");
    expect(revs).toHaveLength(2);
    expect(revs[0].date).toBe("2026-12-15T02:00:00Z"); // newest first
    expect(revs[1].date).toBe("2026-12-15T01:00:00Z");
    expect(revs[0].author).toBe("Alice");

    expect(await history.readRevision("Notes.md", revs[1].id)).toBe("# Version 1");
    expect(await history.listRevisions("Missing.md")).toEqual([]);
  });
});
