import type { FileSystem } from "./fs";
import { PageIconsStore } from "./page-icons";

export const DEMO_START_PAGE = "Welcome";

export interface DemoDataset {
  files: Record<string, string>;
  icons: Record<string, string>;
  startPage: string;
}

export function buildDemoDataset(): DemoDataset {
  return {
    startPage: DEMO_START_PAGE,
    files: {
      "Welcome.md": [
        "# Welcome to Notes Editor",
        "",
        "A lightweight personal notes workspace built around plain Markdown files and nested pages. Everything you edit here stays right in your browser — click **Reset demo** anytime to start fresh.",
        "",
        "## Try it out",
        "",
        "- [x] Click any page in the sidebar or press `Ctrl+P` to jump quickly",
        "- [ ] Tick a checkbox or type `/table` to insert a new table",
        "- [ ] Open [[Projects/Launch checklist]] or jot something down in [[Quick notes]]",
        "",
        "## Feature overview",
        "",
        "| Feature | How it works |",
        "| --- | --- |",
        "| Plain Markdown | Every page is a standard `.md` file you own |",
        "| Nested pages | Drag pages in the sidebar to reorganize |",
        "| Cloud sync | Connect Google Drive or a private GitHub repo |",
        "",
        "<details>",
        "<summary>Tips & keyboard shortcuts</summary>",
        "",
        "- `Ctrl+P` — Quick switcher",
        "- `Ctrl+Shift+F` — Search across all pages",
        "- `Ctrl+Enter` — Toggle a checkbox on the current line",
        "- `Ctrl+Shift+.` — Wrap the selection in a toggle block",
        "",
        "</details>",
        "",
      ].join("\n"),

      "Projects.md": [
        "# Projects",
        "",
        "Organize related notes as nested sub-pages underneath a parent note:",
        "",
        "- [[Projects/Launch checklist]] — Release steps and status table",
        "- [[Projects/Reading list]] — Articles and reference notes with toggles",
        "",
      ].join("\n"),

      "Projects/Launch checklist.md": [
        "# Launch checklist",
        "",
        "## Tasks",
        "",
        "- [x] Write landing page copy",
        "- [x] Verify offline editing in browser storage",
        "- [ ] Share preview link with early testers",
        "- [ ] Publish changelog",
        "",
        "## Milestones",
        "",
        "| Milestone | Owner | Status |",
        "| --- | --- | --- |",
        "| Web preview | Alex | Done |",
        "| Mobile layout check | Sam | In progress |",
        "| Public launch | Team | Planned |",
        "",
      ].join("\n"),

      "Projects/Reading list.md": [
        "# Reading list",
        "",
        "Keep reference links and collapsible summaries tidy in one place.",
        "",
        "<details>",
        "<summary>Local-first software notes</summary>",
        "",
        "- Fast edits with zero network wait",
        "- Plain files remain readable years from now",
        "- Reference: [Markdown Guide](https://www.markdownguide.org/)",
        "",
        "</details>",
        "",
        "<details>",
        "<summary>Writing habits</summary>",
        "",
        "- Capture rough ideas first in [[Quick notes]]",
        "- Promote useful ideas into structured pages under [[Projects]]",
        "",
        "</details>",
        "",
      ].join("\n"),

      "Quick notes.md": [
        "# Quick notes",
        "",
        "A scratchpad for ideas, meeting snippets, and quick todos.",
        "",
        "- Follow up on design feedback",
        "- [ ] Review [[Projects/Launch checklist]] before Friday",
        "- [ ] Pick a book from [[Projects/Reading list]]",
        "",
      ].join("\n"),
    },
    icons: {
      Welcome: "✨",
      Projects: "svg:rocket",
      "Projects/Launch checklist": "svg:check",
      "Projects/Reading list": "svg:book",
      "Quick notes": "📝",
    },
  };
}

export async function seedDemoWorkspace(
  notesFs: FileSystem,
): Promise<DemoDataset> {
  const dataset = buildDemoDataset();
  for (const [path, content] of Object.entries(dataset.files)) {
    await notesFs.writeText(path, content);
  }
  const iconsStore = new PageIconsStore(notesFs);
  await iconsStore.save({
    version: 1,
    icons: { ...dataset.icons },
  });
  return dataset;
}
