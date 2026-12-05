/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import tauriConf from "../src-tauri/tauri.conf.json";
import cargoToml from "../src-tauri/Cargo.toml?raw";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { cleanPageName } from "../src/core/names";
import { PageStore, type TreeNode } from "../src/core/pages";
import { LONG_PAGE, SAMPLE_DEFAULTS, generateSampleNotes } from "../src/core/sample-notes";
import { searchPages } from "../src/core/search";

describe("release versions", () => {
  it("are the same in package.json, tauri.conf.json and Cargo.toml", () => {
    const version = pkg.version;
    const cargo = /^version\s*=\s*"([^"]+)"/m.exec(cargoToml)?.[1];
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(tauriConf.version).toBe(version);
    expect(cargo).toBe(version);
  });
});

describe("sample notes at the expected scale", () => {
  const files = generateSampleNotes();
  const paths = Object.keys(files);

  it(`makes ${SAMPLE_DEFAULTS.pages} pages, ${SAMPLE_DEFAULTS.depth} levels deep, the same every time`, () => {
    expect(SAMPLE_DEFAULTS).toEqual({ pages: 450, depth: 8, seed: 1 });
    expect(paths).toHaveLength(450);
    expect(Math.max(...paths.map((p) => p.split("/").length))).toBe(8);
    expect(generateSampleNotes()).toEqual(files);
    expect(generateSampleNotes({ seed: 2 })).not.toEqual(files);
    expect(Object.keys(generateSampleNotes({ pages: 50, depth: 3 }))).toHaveLength(50);
  });

  it("uses valid names, and every child folder has its page", () => {
    for (const p of paths) {
      const parts = p.slice(0, -3).split("/");
      for (const part of parts) expect(cleanPageName(part)).toMatchObject({ ok: true, name: part });
      for (let i = 1; i < parts.length; i++) expect(files[`${parts.slice(0, i).join("/")}.md`], p).toBeDefined();
    }
  });

  it("has typical pages of 100–250 lines and one 500-line checklist nested 5 levels", () => {
    const lines = (t: string) => t.split("\n").length - 1;
    const long = files[`${LONG_PAGE}.md`];
    expect(lines(long)).toBe(500);
    expect(long).toMatch(/^ {8}- \[[ x]\] /m);
    expect(long).not.toMatch(/^ {10}- /m);
    for (const p of paths) {
      if (p === `${LONG_PAGE}.md`) continue;
      expect(lines(files[p]), p).toBeGreaterThanOrEqual(100);
      expect(lines(files[p]), p).toBeLessThanOrEqual(250);
    }
  });

  it("loads into the page store, and search over all of it stays well inside the 500 ms target", async () => {
    const store = new PageStore(new MemoryFileSystem(files));
    const tree = await store.listTree();
    const count = (nodes: TreeNode[]): number => nodes.reduce((s, n) => s + 1 + count(n.children), 0);
    expect(count(tree)).toBe(450);
    const pages = paths.map((p) => ({ path: p.slice(0, -3), text: files[p] }));
    const t0 = performance.now();
    const results = searchPages(pages, "viec can lam");
    const ms = performance.now() - t0;
    expect(results.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(500);
  });
});
