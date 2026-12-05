/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { cleanPageName } from "../src/core/names";
import { classifyRepo } from "../src/core/second-device";
import { parseSettings } from "../src/core/settings";
import { isPagePath } from "../src/core/sync-plan";
import { findToggles } from "../src/editor/toggles";

// The template repo's content lives in `template/`; the user copies it into the public `notes-template` repo.
const raw = import.meta.glob("../template/**/*", { query: "?raw", import: "default", eager: true, exhaustive: true }) as Record<string, string>;
const contents = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.slice("../template/".length), v]));
const files = Object.keys(contents).sort();
const read = (p: string) => contents[p];
const pages = files.filter(isPagePath);
const textFiles = files.filter((p) => /\.(md|json|txt)$|^\.gitattributes$|\/\.gitattributes$/.test(p));

describe("template repo", () => {
  it("has the welcome page, the format guide for agents, the README, default settings and line-ending rules", () => {
    for (const p of ["Welcome.md", "NOTES-FORMAT.md", ".github/README.md", ".notes-editor/settings.json", ".gitattributes"]) {
      expect(files).toContain(p);
    }
  });

  it("keeps the README out of the notes (GitHub shows .github/README.md on the repo page)", () => {
    expect(files).not.toContain("README.md");
    const readme = read(".github/README.md");
    expect(readme).toContain("Use this template");
    expect(readme.toLowerCase()).toContain("private");
  });

  it("counts as a fresh repo, so the first device to connect uploads instead of asking", () => {
    expect(classifyRepo(files)).toBe("fresh");
    expect(files.some((p) => p.startsWith(".notes-editor/devices/") || p.startsWith(".trash/"))).toBe(false);
  });

  it("uses valid page names, and every child folder has its page", () => {
    for (const p of pages) {
      const parts = p.slice(0, -3).split("/");
      for (const part of parts) {
        const r = cleanPageName(part);
        expect(r.ok && r.name === part, `${p}: "${part}"`).toBe(true);
      }
      for (let i = 1; i < parts.length; i++) {
        expect(files, `${p} needs ${parts.slice(0, i).join("/")}.md`).toContain(`${parts.slice(0, i).join("/")}.md`);
      }
    }
  });

  it("shows the main features: a nested page, a toggle, and a checklist", () => {
    expect(pages.some((p) => p.includes("/"))).toBe(true);
    const all = pages.map(read).join("\n");
    expect(pages.some((p) => findToggles(read(p)).length > 0)).toBe(true);
    expect(all).toMatch(/^\s*- \[ \] /m);
    expect(all).toMatch(/^\s*- \[x\] /m);
  });

  it("ships the default settings, with nothing to warn about", () => {
    const { settings, warnings } = parseSettings(read(".notes-editor/settings.json"));
    expect(warnings).toEqual([]);
    expect(settings.version).toBe(1);
  });

  it("holds plain LF text in NFC, ending in a newline", () => {
    for (const p of textFiles) {
      const t = read(p);
      expect(t.includes("\r"), `${p} has CR`).toBe(false);
      expect(t.normalize("NFC") === t, `${p} not NFC`).toBe(true);
      expect(t.endsWith("\n"), `${p} no final newline`).toBe(true);
    }
  });

  it("holds nothing personal or secret", () => {
    for (const p of textFiles) {
      const t = read(p);
      expect(t, p).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_/);
      expect(t, p).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    }
  });
});
