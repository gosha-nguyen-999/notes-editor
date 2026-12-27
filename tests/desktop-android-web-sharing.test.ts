/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import {
  emptyPublicShares,
  forgetPublicSharesInside,
  normalizeWebAppUrl,
  parsePublicShares,
  prunePublicSharesToTree,
  remapPublicSharesInside,
  serializePublicShares,
  setPublicShare,
  setPublicSharesWebUrl,
} from "../src/core/public-shares";
import type { TreeNode } from "../src/core/pages";
import shareDialogSource from "../src/ui/ShareDialog.tsx?raw";
import appSource from "../src/ui/App.tsx?raw";
import tauriConf from "../src-tauri/tauri.conf.json";

describe("normalizeWebAppUrl & synced webUrl (src/core/public-shares.ts)", () => {
  it("normalizes valid https and localhost http URLs and rejects unsafe URLs", () => {
    expect(normalizeWebAppUrl("https://notes-editor.example.workers.dev/")).toBe(
      "https://notes-editor.example.workers.dev",
    );
    expect(
      normalizeWebAppUrl(
        "  https://notes.example.com/app/?foo=bar#/page/Welcome  ",
      ),
    ).toBe("https://notes.example.com/app");
    expect(normalizeWebAppUrl("http://localhost:1420/")).toBe(
      "http://localhost:1420",
    );
    expect(normalizeWebAppUrl("http://127.0.0.1:8787/")).toBe(
      "http://127.0.0.1:8787",
    );

    // Reject remote plaintext http, non-http schemes, credentials, and invalid inputs
    expect(normalizeWebAppUrl("http://notes.example.com")).toBeNull();
    expect(normalizeWebAppUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeWebAppUrl("file:///C:/notes")).toBeNull();
    expect(normalizeWebAppUrl("https://user:pass@notes.example.com")).toBeNull();
    expect(normalizeWebAppUrl("not a url")).toBeNull();
    expect(normalizeWebAppUrl("")).toBeNull();
    expect(normalizeWebAppUrl(null)).toBeNull();
  });

  it("round-trips webUrl in shares.json while keeping unset webUrl omitted", () => {
    const empty = emptyPublicShares();
    expect("webUrl" in empty).toBe(false);
    expect(serializePublicShares(empty)).not.toContain("webUrl");

    const withUrl = setPublicSharesWebUrl(
      empty,
      "https://notes-editor.example.workers.dev/",
    );
    expect(withUrl.webUrl).toBe("https://notes-editor.example.workers.dev");

    const serialized = serializePublicShares(withUrl);
    expect(serialized).toContain("https://notes-editor.example.workers.dev");
    const parsed = parsePublicShares(serialized);
    expect(parsed.webUrl).toBe("https://notes-editor.example.workers.dev");

    const cleared = setPublicSharesWebUrl(parsed, null);
    expect(cleared.webUrl).toBeUndefined();
    expect(serializePublicShares(cleared)).not.toContain("webUrl");
  });

  it("preserves webUrl across setPublicShare, remap, forget, and prune", () => {
    const rec = {
      id: "AbCd1234EfGh5678",
      editToken: "tok-secret-1234567890",
      updatedAt: "2026-12-27T10:00:00.000Z",
    };

    let data = setPublicSharesWebUrl(
      emptyPublicShares(),
      "https://notes-editor.example.workers.dev",
    );
    data = setPublicShare(data, "Work/Plan", rec);
    expect(data.webUrl).toBe("https://notes-editor.example.workers.dev");

    const remapped = remapPublicSharesInside(data, "Work", "Archive/Work");
    expect(remapped.webUrl).toBe("https://notes-editor.example.workers.dev");

    const forgotten = forgetPublicSharesInside(remapped, "Archive");
    expect(forgotten.webUrl).toBe("https://notes-editor.example.workers.dev");

    const tree: TreeNode[] = [
      { name: "Other", path: "Other", hasFile: true, children: [] },
    ];
    const pruned = prunePublicSharesToTree(remapped, tree);
    expect(pruned.webUrl).toBe("https://notes-editor.example.workers.dev");
  });
});

describe("Desktop & Android Share UI and Tauri CSP wiring", () => {
  it("ShareDialog supports configurable webUrl for desktop/Android", () => {
    expect(shareDialogSource).toContain("showWebUrlConfig");
    expect(shareDialogSource).toContain("onSaveWebUrl");
    expect(shareDialogSource).toContain("normalizeWebAppUrl");
  });

  it("App wires synced webUrl, non-web ShareDialog, and baseUrl for public share API calls", () => {
    expect(appSource).toContain("setPublicSharesWebUrl");
    expect(appSource).toContain("normalizeWebAppUrl");
    expect(appSource).toContain("showWebUrlConfig");
    expect(appSource).toContain("baseUrl");
    expect(appSource).not.toMatch(/\{isWebRuntime\(\)\s*&&\s*shareDialogPath !== null/);
  });

  it("tauri.conf.json CSP connect-src permits https: for deployed share endpoints", () => {
    const csp = tauriConf.app.security.csp;
    expect(csp).toMatch(/connect-src[^;]*\bhttps:(?:\s|;|$)/);
  });
});
