/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import connectGoogleSrc from "../src/ui/ConnectGoogleScreen.tsx?raw";
import appSrc from "../src/ui/App.tsx?raw";
import { PageStore } from "../src/core/pages";
import { GOOGLE_DRIVE_SCOPES } from "../src/core/google-auth";
import {
  MemoryKvStore,
  normalizeWebPath,
  type StorageLike,
  WebFileSystem,
  WebTokenStore,
} from "../src/platform/web-fs";
import {
  buildGisTokenRequest,
  fetchGoogleUserEmail,
  isGisTokenExpired,
  parseGisTokenResponse,
  parseWebGoogleToken,
  serializeWebGoogleToken,
} from "../src/platform/web-auth";
import { isTauriRuntime, isWebRuntime } from "../src/platform/index";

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

describe("Runtime detection (Task 073)", () => {
  it("distinguishes Tauri runtime from standard browser/Node runtime", () => {
    expect(isTauriRuntime({ __TAURI_INTERNALS__: {} })).toBe(true);
    expect(isWebRuntime({ __TAURI_INTERNALS__: {} })).toBe(false);

    expect(isTauriRuntime({})).toBe(false);
    expect(isWebRuntime({})).toBe(true);
    expect(isTauriRuntime(undefined)).toBe(false);
    expect(isWebRuntime(undefined)).toBe(true);
  });
});

describe("WebFileSystem & WebTokenStore in src/platform/web-fs.ts (Task 073)", () => {
  it("enforces path safety and supports full FileSystem + PageStore operations with atomic folder rename", async () => {
    expect(() => normalizeWebPath("../escape.md")).toThrow();
    expect(() => normalizeWebPath("bad\\sep.md")).toThrow();

    const kv = new MemoryKvStore();
    const fs = new WebFileSystem(kv);
    const store = new PageStore(fs);

    await store.createPage("", "Work");
    await store.createPage("Work", "Notes");
    await store.write("Work/Notes", "Hello **web** 🍜");

    const bytes = new Uint8Array([1, 2, 3, 4]);
    await fs.writeBytes("Work/Notes/.assets/a.png", bytes);
    bytes[0] = 99;
    expect(await fs.readBytes("Work/Notes/.assets/a.png")).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    await store.rename("Work", "Projects");
    expect(await store.read("Projects/Notes")).toBe("Hello **web** 🍜");
    expect(await fs.readBytes("Projects/Notes/.assets/a.png")).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    await fs.clearAll();
    expect(await fs.list("")).toEqual([]);
  });

  it("isolates namespaced tokens and validates account keys", () => {
    const storage = createFakeStorage();
    storage.setItem("keep", "1");
    const tokens = new WebTokenStore(storage);

    tokens.save("github", "ghp_sample");
    expect(tokens.load("github")).toBe("ghp_sample");
    tokens.save("github:alice/my-notes", "github_pat_sample");
    expect(tokens.load("github:alice/my-notes")).toBe("github_pat_sample");
    tokens.save("google:alice+notes@example.com", "{\"accessToken\":\"ya29\"}");
    expect(tokens.load("google:alice+notes@example.com")).toBe(
      "{\"accessToken\":\"ya29\"}",
    );
    tokens.clearAll();
    expect(tokens.load("github")).toBeNull();
    expect(tokens.load("github:alice/my-notes")).toBeNull();
    expect(tokens.load("google:alice+notes@example.com")).toBeNull();
    expect(storage.getItem("keep")).toBe("1");
    expect(() => tokens.save("../bad", "x")).toThrow();
    expect(() => tokens.save("github:alice/../secret", "x")).toThrow();
    expect(() => tokens.save("github:alice/my notes", "x")).toThrow();
  });
});

describe("Web GIS auth helpers in src/platform/web-auth.ts (Task 073)", () => {
  it("serializes/parses stored web Google tokens and checks expiry", () => {
    const now = 1_700_000_000_000;
    const raw = serializeWebGoogleToken({
      accessToken: "ya29_sample",
      expiresAtMs: now + 3_600_000,
    });
    expect(parseWebGoogleToken(raw)).toEqual({
      accessToken: "ya29_sample",
      expiresAtMs: now + 3_600_000,
    });
    expect(parseWebGoogleToken(null)).toBeNull();
    expect(parseWebGoogleToken("{bad json")).toBeNull();
    expect(parseWebGoogleToken('{"accessToken":""}')).toBeNull();

    const req = buildGisTokenRequest({ clientId: "web-client-id" });
    expect(req.scope).toBe(GOOGLE_DRIVE_SCOPES.join(" "));

    const parsed = parseGisTokenResponse(
      { access_token: "ya29_ok", expires_in: 1800, token_type: "Bearer" },
      now,
    );
    expect(isGisTokenExpired(parsed.expiresAtMs, now + 5000)).toBe(false);
    expect(isGisTokenExpired(parsed.expiresAtMs, parsed.expiresAtMs - 10_000)).toBe(
      true,
    );
  });

  it("fetches user email from Google userinfo endpoint cleanly", async () => {
    const fakeFetch = async (url: string, init?: RequestInit) => {
      expect(url).toContain("googleapis.com/oauth2/v3/userinfo");
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer ya29_test");
      return new Response(JSON.stringify({ email: "user@example.com" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    expect(await fetchGoogleUserEmail("ya29_test", fakeFetch)).toBe(
      "user@example.com",
    );

    const errFetch = async () =>
      new Response(JSON.stringify({ error: "invalid_token" }), { status: 401 });
    await expect(fetchGoogleUserEmail("bad", errFetch)).rejects.toThrow();
  });

  it("wires Web GIS auth in ConnectGoogleScreen.tsx and App.tsx", () => {
    expect(connectGoogleSrc).toContain("isWebRuntime");
    expect(connectGoogleSrc).toContain("requestBrowserGoogleAccessToken");
    expect(connectGoogleSrc).toContain("fetchGoogleUserEmail");
    expect(appSrc).toContain("isWebRuntime");
    expect(appSrc).toContain("parseWebGoogleToken");
  });
});
