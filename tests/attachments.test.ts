import { describe, expect, it } from "vitest";
import {
  ASSETS_DIR,
  AttachmentError,
  cleanAssetFileName,
  formatAssetLinkTarget,
  formatImageMarkdown,
  imageExtensionForMime,
  isImageFileName,
  isPageAssetPath,
  MAX_ATTACHMENT_BYTES,
  mimeForFileName,
  pageAssetsDir,
  resolveAssetLink,
  rewritePageAssetLinks,
  savePageAsset,
  uniqueAssetName,
} from "../src/core/attachments";
import {
  decodeBase64Bytes,
  encodeBase64Bytes,
  GitHubRemote,
} from "../src/core/github-remote";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageStore } from "../src/core/pages";
import {
  emptySyncState,
  gitBlobSha,
  gitBlobShaBytes,
  isBinarySyncedPath,
  isPagePath,
  isSyncedPath,
  scanLocal,
  type ShaMap,
  type SyncState,
} from "../src/core/sync-plan";
import {
  runSync,
  type Remote,
  type RemoteHead,
  type SyncStoreLike,
  type TreeChange,
} from "../src/core/sync-run";
import { Trash } from "../src/core/trash";

// Minimal non-UTF-8 binary sample (PNG signature + arbitrary bytes including 0x00 and 0xFF)
const PNG_A = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x01]);
const PNG_B = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x02]);
const PNG_C = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x03]);

describe("attachment helpers", () => {
  it("recognises supported raster image extensions and MIME types, rejecting SVG and non-images", () => {
    expect(ASSETS_DIR).toBe(".assets");
    expect(MAX_ATTACHMENT_BYTES).toBe(10 * 1024 * 1024);

    for (const name of ["a.png", "B.JPG", "c.jpeg", "d.gif", "e.webp", "f.bmp", "g.avif"]) {
      expect(isImageFileName(name)).toBe(true);
    }
    for (const name of ["icon.svg", "doc.pdf", "notes.md", "plain", ".png"]) {
      expect(isImageFileName(name)).toBe(false);
    }

    expect(imageExtensionForMime("image/png")).toBe(".png");
    expect(imageExtensionForMime("IMAGE/JPEG; charset=utf-8")).toBe(".jpg");
    expect(imageExtensionForMime("image/webp")).toBe(".webp");
    expect(imageExtensionForMime("image/svg+xml")).toBeNull();
    expect(imageExtensionForMime("application/pdf")).toBeNull();

    expect(mimeForFileName("photo.JPG")).toBe("image/jpeg");
    expect(mimeForFileName("shot.png")).toBe("image/png");
    expect(mimeForFileName("report.pdf")).toBe("application/octet-stream");
  });

  it("identifies page asset paths and rejects root, nested, dot, or non-asset paths", () => {
    expect(pageAssetsDir("Work/Week 2")).toBe("Work/Week 2/.assets");
    expect(() => pageAssetsDir("")).toThrow(AttachmentError);

    for (const p of [
      "Home/.assets/pic.png",
      "Work/Week 2/.assets/screenshot 1.jpg",
      "Hòa/Tuần 1/.assets/ảnh.webp",
      "Work/.assets/report.pdf",
    ]) {
      expect(isPageAssetPath(p)).toBe(true);
      expect(isSyncedPath(p)).toBe(true);
      expect(isPagePath(p)).toBe(false);
      expect(isBinarySyncedPath(p)).toBe(true);
    }

    for (const p of [
      ".assets/pic.png",
      "Work/.assets/sub/pic.png",
      "Work/.assets/.hidden.png",
      "Work/.hidden/pic.png",
      "image.png",
      "Work/pic.png",
      ".trash/abc/Work/.assets/pic.png",
      ".notes-editor/.assets/a.png",
      "../Work/.assets/pic.png",
      "",
    ]) {
      expect(isPageAssetPath(p)).toBe(false);
    }
  });

  it("cleans filenames, handles reserved names and 255-byte limits, and deduplicates case-insensitively", () => {
    expect(cleanAssetFileName("  My:Photo?.PNG  ")).toBe("My-Photo-.png");
    expect(cleanAssetFileName("CON.png")).toBe("image.png");
    expect(cleanAssetFileName("... .jpg", "pic")).toBe("pic.jpg");
    expect(cleanAssetFileName("a\u0301nh.png")).toBe("\u00e1nh.png"); // NFC

    const longName = `${"a".repeat(300)}.png`;
    const cleaned = cleanAssetFileName(longName);
    expect(cleaned.endsWith(".png")).toBe(true);
    expect(new TextEncoder().encode(cleaned).byteLength).toBeLessThanOrEqual(255);

    expect(uniqueAssetName("pic.png", ["PIC.PNG", "pic (2).png"])).toBe("pic (3).png");
    expect(uniqueAssetName("notes", ["notes"])).toBe("notes (2)");
  });

  it("formats and resolves relative asset markdown links safely", () => {
    expect(formatAssetLinkTarget("Work/Week 2", "my pic (2).png")).toBe(
      "Week%202/.assets/my%20pic%20%282%29.png",
    );
    expect(formatImageMarkdown("Work/Week 2", "my pic.png", "Sprint [v1]\nline")).toBe(
      "![Sprint v1 line](Week%202/.assets/my%20pic.png)",
    );

    expect(resolveAssetLink("Work/Week 2", "Week%202/.assets/my%20pic.png")).toBe(
      "Work/Week 2/.assets/my pic.png",
    );
    expect(resolveAssetLink("Work/Week 2", "./Week%202/.assets/pic.png")).toBe(
      "Work/Week 2/.assets/pic.png",
    );
    expect(resolveAssetLink("Work/Week 2", "<Week 2/.assets/my pic.png>")).toBe(
      "Work/Week 2/.assets/my pic.png",
    );
    expect(resolveAssetLink("Home", "Home/.assets/a.png")).toBe("Home/.assets/a.png");

    // External URLs, traversal, and non-asset targets return null
    for (const bad of [
      "https://example.com/a.png",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "file:///c:/x.png",
      "../Other/.assets/a.png",
      "Week%202/plain.png",
      ".assets/a.png",
      "",
    ]) {
      expect(resolveAssetLink("Work/Week 2", bad)).toBeNull();
    }
  });

  it("rewrites only the renamed page's asset links and skips code fences and inline code", () => {
    const input = [
      "![shot](Week%202/.assets/a%201.png)",
      '![cap](Week%202/.assets/b.jpg "caption")',
      "![angle](<Week 2/.assets/c 2.png>)",
      "[spec](Week%202/.assets/spec.pdf)",
      "![other](Week%201/.assets/keep.png)",
      "![ext](https://example.com/Week%202/.assets/keep.png)",
      "Inline `![code](Week%202/.assets/skip.png)` stays literal.",
      "```md",
      "![fenced](Week%202/.assets/skip2.png)",
      "```",
    ].join("\n");

    const expected = [
      "![shot](Week%203/.assets/a%201.png)",
      '![cap](Week%203/.assets/b.jpg "caption")',
      "![angle](<Week 3/.assets/c 2.png>)",
      "[spec](Week%203/.assets/spec.pdf)",
      "![other](Week%201/.assets/keep.png)",
      "![ext](https://example.com/Week%202/.assets/keep.png)",
      "Inline `![code](Week%202/.assets/skip.png)` stays literal.",
      "```md",
      "![fenced](Week%202/.assets/skip2.png)",
      "```",
    ].join("\n");

    expect(rewritePageAssetLinks(input, "Week 2", "Week 3")).toBe(expected);
  });
});

describe("MemoryFileSystem binary I/O and savePageAsset", () => {
  it("round-trips exact binary bytes and enforces size, empty, and image type checks", async () => {
    const fs = new MemoryFileSystem({ "Work/Week 2.md": "# Week 2\n" });
    const now = () => new Date("2026-12-13T04:05:06Z");

    const saved1 = await savePageAsset({
      fs,
      pagePath: "Work/Week 2",
      bytes: PNG_A,
      mimeType: "image/png",
      imagesOnly: true,
      now,
    });
    expect(saved1).toEqual({
      fileName: "image-20261213-040506.png",
      repoPath: "Work/Week 2/.assets/image-20261213-040506.png",
      markdownTarget: "Week%202/.assets/image-20261213-040506.png",
    });
    expect(await fs.readBytes(saved1.repoPath)).toEqual(PNG_A);

    // Same timestamp deduplicates cleanly
    const saved2 = await savePageAsset({
      fs,
      pagePath: "Work/Week 2",
      bytes: PNG_B,
      mimeType: "image/png",
      imagesOnly: true,
      now,
    });
    expect(saved2.fileName).toBe("image-20261213-040506 (2).png");
    expect(await fs.readBytes(saved2.repoPath)).toEqual(PNG_B);

    // Empty file rejected
    await expect(
      savePageAsset({ fs, pagePath: "Work/Week 2", bytes: new Uint8Array(0), fileName: "a.png", imagesOnly: true }),
    ).rejects.toMatchObject({ code: "empty" });

    // Oversized file (> 10 MiB) rejected
    const oversized = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    await expect(
      savePageAsset({ fs, pagePath: "Work/Week 2", bytes: oversized, fileName: "big.png", imagesOnly: true }),
    ).rejects.toMatchObject({ code: "too-large", maxBytes: MAX_ATTACHMENT_BYTES });

    // Unsupported type rejected when imagesOnly is true, allowed when false
    await expect(
      savePageAsset({ fs, pagePath: "Work/Week 2", bytes: PNG_A, fileName: "doc.pdf", imagesOnly: true }),
    ).rejects.toMatchObject({ code: "unsupported-type" });

    const pdf = await savePageAsset({
      fs,
      pagePath: "Work/Week 2",
      bytes: PNG_A,
      fileName: "doc.pdf",
      imagesOnly: false,
    });
    expect(pdf.repoPath).toBe("Work/Week 2/.assets/doc.pdf");
  });
});

describe("PageStore & Trash asset handling", () => {
  it("moves .assets with the page and rewrites relative links on rename, move, duplicate, and clash restore", async () => {
    const fs = new MemoryFileSystem({
      "Work.md": "# Work",
      "Work/Week 2.md": "# Week 2\n![pic](Week%202/.assets/shot.png)\n",
      "Archive.md": "# Archive",
    });
    await fs.writeBytes("Work/Week 2/.assets/shot.png", PNG_A);

    const store = new PageStore(fs);
    // Page with only .assets has no phantom children in the tree
    const tree = await store.listTree();
    const work = tree.find((n) => n.path === "Work")!;
    expect(work.children).toHaveLength(1);
    expect(work.children[0].children).toEqual([]);

    // Rename moves .assets and updates markdown link
    await store.rename("Work/Week 2", "Week 3");
    expect(await fs.exists("Work/Week 2/.assets/shot.png")).toBeNull();
    expect(await fs.readBytes("Work/Week 3/.assets/shot.png")).toEqual(PNG_A);
    expect(await store.read("Work/Week 3")).toBe("# Week 2\n![pic](Week%203/.assets/shot.png)\n");

    // Move moves .assets and keeps relative link valid
    await store.move("Work/Week 3", "Archive");
    expect(await fs.readBytes("Archive/Week 3/.assets/shot.png")).toEqual(PNG_A);
    expect(await store.read("Archive/Week 3")).toBe("# Week 2\n![pic](Week%203/.assets/shot.png)\n");

    // Duplicate copies .assets and rewrites root copy's relative link
    const copyPath = await store.duplicate("Archive/Week 3");
    expect(copyPath).toBe("Archive/Week 3 copy");
    expect(await fs.readBytes("Archive/Week 3 copy/.assets/shot.png")).toEqual(PNG_A);
    expect(await store.read("Archive/Week 3 copy")).toBe(
      "# Week 2\n![pic](Week%203%20copy/.assets/shot.png)\n",
    );

    // Trash move + clash restore moves .assets back and rewrites relative link
    const trash = new Trash(fs, () => new Date("2026-12-13T10:00:00Z"));
    const item = await trash.moveToTrash("Archive/Week 3");
    await store.createPage("Archive", "Week 3"); // force clash on restore
    const restored = await trash.restore(item.id);
    expect(restored).toBe("Archive/Week 3 (2)");
    expect(await fs.readBytes("Archive/Week 3 (2)/.assets/shot.png")).toEqual(PNG_A);
    expect(await store.read("Archive/Week 3 (2)")).toBe(
      "# Week 2\n![pic](Week%203%20%282%29/.assets/shot.png)\n",
    );
  });
});

describe("GitHubRemote binary blobs and base64 helpers", () => {
  it("encodes/decodes arbitrary binary bytes and calls base64 /git/blobs endpoints", async () => {
    const b64 = encodeBase64Bytes(PNG_A);
    expect(decodeBase64Bytes(b64)).toEqual(PNG_A);

    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const remote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async (input, init) => {
        const url = String(input);
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({ url, method: init?.method ?? "GET", body });
        if (url.endsWith("/git/blobs") && init?.method === "POST") {
          return new Response(JSON.stringify({ sha: "blobsha123" }), { status: 201 });
        }
        if (url.endsWith("/git/blobs/blobsha123")) {
          return new Response(
            JSON.stringify({ encoding: "base64", content: `${b64.slice(0, 6)}\n${b64.slice(6)}\n` }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({}), { status: 201 });
      },
    });

    const sha = await remote.createBlobBytes(PNG_A);
    expect(sha).toBe("blobsha123");
    expect(calls[0]).toEqual({
      url: "https://api.github.com/repos/octo/notes/git/blobs",
      method: "POST",
      body: { content: b64, encoding: "base64" },
    });

    expect(await remote.getBlobBytes("blobsha123")).toEqual(PNG_A);
  });
});

describe("binary GitHub sync (scanLocal + runSync)", () => {
  class BinaryFakeRemote implements Remote {
    blobs = new Map<string, Uint8Array>();
    trees = new Map<string, ShaMap>();
    commits = new Map<string, { tree: string; parent: string | null; message: string }>();
    head: string | null = null;
    private n = 0;

    private async putBytes(bytes: Uint8Array): Promise<string> {
      const sha = await gitBlobShaBytes(bytes);
      this.blobs.set(sha, new Uint8Array(bytes));
      return sha;
    }
    private newTree(files: ShaMap): string {
      const id = `tree-${++this.n}`;
      this.trees.set(id, { ...files });
      return id;
    }
    private newCommit(tree: string, parent: string | null, message: string): string {
      const id = (++this.n).toString(16).padStart(40, "0");
      this.commits.set(id, { tree, parent, message });
      return id;
    }

    currentTree(): ShaMap {
      return this.head ? { ...this.trees.get(this.commits.get(this.head)!.tree)! } : {};
    }
    async getHead(): Promise<RemoteHead | null> {
      return this.head ? { commit: this.head, tree: this.commits.get(this.head)!.tree } : null;
    }
    async getFiles(tree: string): Promise<ShaMap> {
      return { ...this.trees.get(tree)! };
    }
    async getBlob(sha: string): Promise<string> {
      return new TextDecoder().decode(this.blobs.get(sha)!);
    }
    async getBlobBytes(sha: string): Promise<Uint8Array> {
      return new Uint8Array(this.blobs.get(sha)!);
    }
    async createBlob(text: string): Promise<string> {
      return this.putBytes(new TextEncoder().encode(text));
    }
    async createBlobBytes(bytes: Uint8Array): Promise<string> {
      return this.putBytes(bytes);
    }
    async createTree(baseTree: string, changes: TreeChange[]): Promise<string> {
      const files = { ...this.trees.get(baseTree)! };
      for (const c of changes) {
        if (c.sha === null) delete files[c.path];
        else files[c.path] = c.sha;
      }
      return this.newTree(files);
    }
    async createCommit(message: string, tree: string, parent: string): Promise<string> {
      return this.newCommit(tree, parent, message);
    }
    async updateRef(commit: string, expected: string): Promise<boolean> {
      if (this.head !== expected) return false;
      this.head = commit;
      return true;
    }
    async createFirstFile(path: string, text: string, message: string): Promise<void> {
      const sha = await this.createBlob(text);
      this.head = this.newCommit(this.newTree({ [path]: sha }), null, message);
    }
    async createFirstFileBytes(path: string, bytes: Uint8Array, message: string): Promise<void> {
      const sha = await this.createBlobBytes(bytes);
      this.head = this.newCommit(this.newTree({ [path]: sha }), null, message);
    }
  }

  class MemSyncStore implements SyncStoreLike {
    state: SyncState = emptySyncState("main");
    bases = new Map<string, string>();
    async load(): Promise<SyncState> {
      return { ...this.state, files: { ...this.state.files } };
    }
    async readBase(path: string): Promise<string | null> {
      return this.bases.get(path) ?? null;
    }
    async commit(next: SyncState, changed: Record<string, string | null>): Promise<void> {
      this.state = { ...next, files: { ...next.files } };
      for (const [p, t] of Object.entries(changed)) {
        if (t === null) this.bases.delete(p);
        else this.bases.set(p, t);
      }
    }
  }

  it("uploads, downloads, keeps both on binary conflict, and skips oversized local assets without storing binary bases", async () => {
    const remote = new BinaryFakeRemote();
    const pcFs = new MemoryFileSystem({ "Home.md": "![a](Home/.assets/pic.png)\n" });
    await pcFs.writeBytes("Home/.assets/pic.png", PNG_A);
    const pcStore = new MemSyncStore();

    // scanLocal hashes binary asset with gitBlobShaBytes and ignores loose non-.assets png
    await pcFs.writeBytes("loose.png", PNG_B);
    const scanned = await scanLocal(pcFs);
    expect(scanned).toEqual({
      "Home.md": await gitBlobSha("![a](Home/.assets/pic.png)\n"),
      "Home/.assets/pic.png": await gitBlobShaBytes(PNG_A),
    });

    // PC uploads page + binary asset; sync-base stays text-only
    const r1 = await runSync({ fs: pcFs, store: pcStore, remote, branch: "main", merge: () => null });
    expect(r1.ok).toBe(true);
    expect(pcStore.bases.has("Home.md")).toBe(true);
    expect(pcStore.bases.has("Home/.assets/pic.png")).toBe(false);

    // Phone downloads both with exact bytes
    const phoneFs = new MemoryFileSystem();
    const phoneStore = new MemSyncStore();
    const r2 = await runSync({ fs: phoneFs, store: phoneStore, remote, branch: "main", merge: () => null });
    expect(r2.ok).toBe(true);
    expect(await phoneFs.readBytes("Home/.assets/pic.png")).toEqual(PNG_A);

    // Both devices overwrite Home/.assets/pic.png differently -> keep both, zero text conflicts
    await pcFs.writeBytes("Home/.assets/pic.png", PNG_B);
    await runSync({ fs: pcFs, store: pcStore, remote, branch: "main", merge: () => null });

    await phoneFs.writeBytes("Home/.assets/pic.png", PNG_C);
    const rConflict = await runSync({ fs: phoneFs, store: phoneStore, remote, branch: "main", merge: () => null });
    expect(rConflict.ok).toBe(true);
    if (rConflict.ok) {
      expect(rConflict.conflicts).toEqual([]);
    }
    expect(await phoneFs.readBytes("Home/.assets/pic.png")).toEqual(PNG_C);
    expect(await phoneFs.readBytes("Home/.assets/pic (conflict).png")).toEqual(PNG_B);

    // PC syncs and gets both copies too
    await runSync({ fs: pcFs, store: pcStore, remote, branch: "main", merge: () => null });
    expect(await pcFs.readBytes("Home/.assets/pic.png")).toEqual(PNG_C);
    expect(await pcFs.readBytes("Home/.assets/pic (conflict).png")).toEqual(PNG_B);

    // Oversized binary file (> 10 MiB) is skipped while normal page edits still sync
    await pcFs.writeText("Home.md", "updated\n");
    await pcFs.writeBytes("Home/.assets/huge.png", new Uint8Array(MAX_ATTACHMENT_BYTES + 1));
    const rBig = await runSync({ fs: pcFs, store: pcStore, remote, branch: "main", merge: () => null });
    expect(rBig.ok).toBe(true);
    if (rBig.ok) {
      expect(rBig.uploaded).toContain("Home.md");
      expect(rBig.skipped).toContain("Home/.assets/huge.png");
    }
    expect(remote.currentTree()["Home/.assets/huge.png"]).toBeUndefined();
  });
});
