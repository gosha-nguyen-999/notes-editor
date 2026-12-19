/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import pageTreeSrc from "../src/ui/PageTree.tsx?raw";
import appSrc from "../src/ui/App.tsx?raw";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageStore } from "../src/core/pages";
import { canDropPage } from "../src/core/move-targets";

describe("canDropPage (Task 068)", () => {
  it("allows valid reparenting and top-level drops", () => {
    expect(canDropPage("Notes", "Work")).toBe(true);
    expect(canDropPage("Work/Week 1", "")).toBe(true);
    expect(canDropPage("Work/Week 1", "Personal")).toBe(true);
    expect(canDropPage("Work/Week 1", "Work/Week 2")).toBe(true);
    // Similar prefix is a sibling, not a descendant
    expect(canDropPage("Work", "Workshop")).toBe(true);
    expect(canDropPage("Work", "Workshop/Sub")).toBe(true);
  });

  it("rejects empty sources, self, descendants, and current parent (no-op)", () => {
    expect(canDropPage("", "Work")).toBe(false);
    expect(canDropPage("   ", "Work")).toBe(false);
    // Already at top level
    expect(canDropPage("Work", "")).toBe(false);
    // Already directly under Work
    expect(canDropPage("Work/Week 1", "Work")).toBe(false);
    // Self
    expect(canDropPage("Work", "Work")).toBe(false);
    expect(canDropPage("Work/Week 1", "Work/Week 1")).toBe(false);
    // Descendants
    expect(canDropPage("Work", "Work/Week 1")).toBe(false);
    expect(canDropPage("Work", "Work/Week 1/Mon")).toBe(false);
  });

  it("integrates cleanly with PageStore.move to reparent and return to top level", async () => {
    const fs = new MemoryFileSystem();
    const store = new PageStore(fs);
    await store.createPage("", "Work");
    await store.createPage("", "Inbox");
    await store.createPage("Inbox", "Draft");
    await store.write("Work", "See [[Inbox/Draft]].");

    expect(canDropPage("Inbox", "Work")).toBe(true);
    const movedPath = await store.move("Inbox", "Work");
    expect(movedPath).toBe("Work/Inbox");
    expect(await store.read("Work")).toBe("See [[Work/Inbox/Draft]].");

    // Now cannot drop Work/Inbox back onto Work (current parent) or into its own child
    expect(canDropPage("Work/Inbox", "Work")).toBe(false);
    expect(canDropPage("Work/Inbox", "Work/Inbox/Draft")).toBe(false);

    // Can move back to top level
    expect(canDropPage("Work/Inbox", "")).toBe(true);
    const topPath = await store.move("Work/Inbox", "");
    expect(topPath).toBe("Inbox");
    expect(await store.read("Work")).toBe("See [[Inbox/Draft]].");
  });
});

describe("Sidebar drag-and-drop wiring (Task 068)", () => {
  it("wires HTML5 drag-and-drop with custom MIME type, drop targets, and onMovePage", () => {
    expect(pageTreeSrc).toContain("canDropPage");
    expect(pageTreeSrc).toContain("application/x-notes-editor-page");
    expect(pageTreeSrc).toContain("is-dragging");
    expect(pageTreeSrc).toContain("is-drop-target");
    expect(pageTreeSrc).toContain("tree-root-drop-zone");
    expect(pageTreeSrc).toContain("onMovePage");
    expect(appSrc).toContain("onMovePage={");
  });
});
