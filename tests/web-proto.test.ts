import { describe, expect, it } from "vitest";
import { PageStore } from "../src/core/pages";
import { GOOGLE_DRIVE_SCOPES } from "../src/core/google-auth";
import {
  buildGisTokenRequest,
  isGisTokenExpired,
  MemoryKvStore,
  normalizeWebPath,
  parseGisTokenResponse,
  type StorageLike,
  WebFileSystemProto,
  WebTokenStoreProto,
} from "../prototypes/web-stage0/web-proto";

function createFakeStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

describe("WebFileSystemProto & normalizeWebPath (Task 072)", () => {
  it("normalizes valid paths and rejects path traversal or bad characters", () => {
    expect(normalizeWebPath("Work/Week 2.md")).toBe("Work/Week 2.md");
    expect(normalizeWebPath("", true)).toBe("");
    expect(() => normalizeWebPath("")).toThrow();
    expect(() => normalizeWebPath("../secret.md")).toThrow();
    expect(() => normalizeWebPath("a/../b.md")).toThrow();
    expect(() => normalizeWebPath("/leading.md")).toThrow();
    expect(() => normalizeWebPath("trailing/")).toThrow();
    expect(() => normalizeWebPath("win\\path.md")).toThrow();
    expect(() => normalizeWebPath("bad\0name.md")).toThrow();
  });

  it("supports text, binary Uint8Array, folder rename, case-only rename, remove, batch reads, and clearAll", async () => {
    const kv = new MemoryKvStore();
    const fs = new WebFileSystemProto(kv);

    expect(await fs.exists("")).toBe("dir");
    expect(await fs.list("")).toEqual([]);

    // Text UTF-8 (Vietnamese + emoji)
    await fs.writeText("Học tập/Phở.md", "# Phở 🍜\n- [ ] Cook");
    expect(await fs.exists("Học tập")).toBe("dir");
    expect(await fs.exists("Học tập/Phở.md")).toBe("file");
    expect(await fs.readText("Học tập/Phở.md")).toBe("# Phở 🍜\n- [ ] Cook");

    // Binary bytes round-trip (isolated from caller buffer mutation)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    await fs.writeBytes("Học tập/.assets/pic.png", png);
    png[0] = 0x00;
    expect(await fs.readBytes("Học tập/.assets/pic.png")).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
    );

    // Folder rename moves nested files and preserves siblings
    await fs.writeText("work.md", "top");
    await fs.rename("Học tập", "Archive/Học tập");
    expect(await fs.exists("Học tập")).toBeNull();
    expect(await fs.readText("Archive/Học tập/Phở.md")).toBe(
      "# Phở 🍜\n- [ ] Cook",
    );
    expect(await fs.readBytes("Archive/Học tập/.assets/pic.png")).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
    );

    // Case-only rename works; overwriting existing target fails
    await fs.rename("work.md", "Work.md");
    expect(await fs.readText("Work.md")).toBe("top");
    await expect(fs.rename("Work.md", "Archive/Học tập/Phở.md")).rejects.toThrow();

    // Batch helpers
    const all = await fs.listAll();
    expect(all[""].map((e) => e.name).sort()).toEqual(["Archive", "Work.md"]);
    const many = await fs.readManyText(["Work.md", "Missing.md"]);
    expect(many).toEqual({ "Work.md": "top" });

    // Remove file leaves parent dir; non-empty dir removal fails
    await expect(fs.remove("Archive")).rejects.toThrow();
    await fs.remove("Work.md");
    expect(await fs.exists("Work.md")).toBeNull();

    // clearAll wipes backing store cleanly (for Reset demo / sign-out)
    await fs.clearAll();
    expect(await fs.list("")).toEqual([]);
  });

  it("works end-to-end with the real PageStore (create, nest, move, link remap, delete)", async () => {
    const fs = new WebFileSystemProto(new MemoryKvStore());
    const store = new PageStore(fs);

    await store.createPage("", "Work");
    await store.createPage("", "Inbox");
    await store.createPage("Inbox", "Idea");
    await store.write("Work", "Check [[Inbox/Idea]].");

    const moved = await store.move("Inbox", "Work");
    expect(moved).toBe("Work/Inbox");
    expect(await store.read("Work")).toBe("Check [[Work/Inbox/Idea]].");

    const tree = await store.listTree();
    expect(tree).toHaveLength(1);
    expect(tree[0].path).toBe("Work");
    expect(tree[0].children[0].path).toBe("Work/Inbox");
    expect(tree[0].children[0].children[0].path).toBe("Work/Inbox/Idea");
  });
});

describe("WebTokenStoreProto (Task 072)", () => {
  it("saves, loads, clears namespaced tokens without touching unrelated keys, and rejects bad account keys", () => {
    const storage = createFakeStorage();
    storage.setItem("other-app-key", "keep-me");

    const tokens = new WebTokenStoreProto(storage);
    expect(tokens.load("github")).toBeNull();

    tokens.save("github", "ghp_test_token_123");
    tokens.save("google", "ya29_test_token_456");
    expect(tokens.load("github")).toBe("ghp_test_token_123");
    expect(tokens.load("google")).toBe("ya29_test_token_456");

    tokens.clear("github");
    expect(tokens.load("github")).toBeNull();
    expect(tokens.load("google")).toBe("ya29_test_token_456");

    tokens.clearAll();
    expect(tokens.load("google")).toBeNull();
    expect(storage.getItem("other-app-key")).toBe("keep-me");

    expect(() => tokens.save("", "x")).toThrow();
    expect(() => tokens.save("../bad", "x")).toThrow();
  });
});

describe("Google Identity Services (GIS) static browser helpers (Task 072)", () => {
  it("builds valid GIS token requests, parses responses with expiry, and detects errors & expiration", () => {
    const req = buildGisTokenRequest({ clientId: " 12345.apps.googleusercontent.com " });
    expect(req.client_id).toBe("12345.apps.googleusercontent.com");
    expect(req.scope).toBe(GOOGLE_DRIVE_SCOPES.join(" "));
    expect(req.prompt).toBe("select_account");
    expect(() => buildGisTokenRequest({ clientId: "   " })).toThrow();

    const now = 1_700_000_000_000;
    const parsed = parseGisTokenResponse(
      {
        access_token: "ya29_live_like_token",
        expires_in: 3600,
        scope: GOOGLE_DRIVE_SCOPES.join(" "),
        token_type: "Bearer",
      },
      now,
    );
    expect(parsed).toEqual({
      accessToken: "ya29_live_like_token",
      expiresAtMs: now + 3_600_000,
      scope: GOOGLE_DRIVE_SCOPES.join(" "),
      tokenType: "Bearer",
    });

    expect(isGisTokenExpired(parsed.expiresAtMs, now + 1000)).toBe(false);
    // Within 60 s skew buffer -> treated as expired
    expect(isGisTokenExpired(parsed.expiresAtMs, parsed.expiresAtMs - 30_000)).toBe(
      true,
    );

    expect(() =>
      parseGisTokenResponse({ error: "access_denied", error_description: "User cancelled" }),
    ).toThrow(/access_denied|User cancelled/);
    expect(() => parseGisTokenResponse({})).toThrow();
  });
});
