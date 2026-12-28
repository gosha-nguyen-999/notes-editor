/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { emptyPageState } from "../src/core/sync-status";
import pageViewSource from "../src/ui/PageView.tsx?raw";
import pageTreeSource from "../src/ui/PageTree.tsx?raw";
import appSource from "../src/ui/App.tsx?raw";

describe("emptyPageState (src/core/sync-status.ts)", () => {
  it("shows syncing-empty state when workspace has no pages yet and sync is active", () => {
    const state = emptyPageState({ hasPages: false, syncing: true });
    expect(state.kind).toBe("syncing-empty");
    expect(state.title).toContain("Syncing");
    expect(state.subtitle).toBeTruthy();
  });

  it("shows empty state when workspace has no pages and is not syncing", () => {
    const state = emptyPageState({ hasPages: false, syncing: false });
    expect(state.kind).toBe("empty");
    expect(state.title).toBe("No pages yet");
    expect(state.subtitle).toBeTruthy();
  });

  it("shows choose state when pages exist, with optional syncing subtitle", () => {
    const idle = emptyPageState({ hasPages: true, syncing: false });
    expect(idle.kind).toBe("choose");
    expect(idle.title).toBe("Choose a page");
    expect(idle.subtitle).toBeNull();

    const busy = emptyPageState({ hasPages: true, syncing: true });
    expect(busy.kind).toBe("choose");
    expect(busy.title).toBe("Choose a page");
    expect(busy.subtitle).toContain("Syncing");
  });
});

describe("Sync loading state UI wiring", () => {
  it("PageView renders icon-led empty/syncing states with a non-blocking New page button", () => {
    expect(pageViewSource).toContain("emptyPageState");
    expect(pageViewSource).toContain("sync-spin");
    expect(pageViewSource).toContain("onNewPage");
    expect(pageViewSource).toContain("New page");
  });

  it("PageTree renders spinning sync icon and Syncing your notes… when empty and syncing", () => {
    expect(pageTreeSource).toContain("sync-spin");
    expect(pageTreeSource).toContain("Syncing your notes");
  });

  it("App passes syncing, hasPages, and onNewPage to PageView", () => {
    expect(appSource).toMatch(/syncing=\{currentSyncStatus\.kind === "syncing"\}/);
    expect(appSource).toMatch(/hasPages=\{tree\.length > 0\}/);
    expect(appSource).toContain("onNewPage={");
  });
});
