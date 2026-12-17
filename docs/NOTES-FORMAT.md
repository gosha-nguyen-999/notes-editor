# Notes Editor Repository Format

This document describes the file layout and Markdown conventions used by **Notes Editor** so AI agents and external tools stay 100% compatible with the desktop and mobile apps.

## 1. Page & Folder Hierarchy

- Every page is a plain UTF-8 Markdown file with `.md` extension and LF (`\n`) line endings.
- Sub-pages of a page `Work.md` live inside a sibling folder of the same name:
  ```text
  Home.md
  Work.md
  Work/
    Plan.md
    Plan/
      Milestones.md
  ```
- Page paths in links and MCP tools omit `.md` (e.g. `Work/Plan/Milestones`).

## 2. Page Naming Rules

- Names are normalized to Unicode NFC and must not be empty.
- Must not start with `.` (dot-prefixed names are reserved for system/asset folders).
- Must not end with trailing dots or spaces.
- Forbidden characters: `\ / : * ? " < > |` and ASCII control characters (`U+0000–U+001F`).
- Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, case-insensitive) are disallowed.
- Sibling names are unique case-insensitively (so Windows and Android stay conflict-free).

## 3. Markdown Conventions

- **Checkboxes / tasks:** Standard GitHub-flavored task lists:
  ```markdown
  - [ ] Open task
  - [x] Completed task
  ```
- **Collapsible toggles:** Standard HTML `<details>` blocks:
  ```markdown
  <details>
  <summary>Toggle title</summary>

  Body content inside the toggle.
  </details>
  ```
- **Internal page links:** Wiki-style links using the full page path (without `.md`), with optional display label:
  - `[[Work/Plan]]`
  - `[[Work/Plan|Q1 Plan]]`
- **Page attachments & images:** Stored in a `.assets/` folder next to the page (`<Page>/.assets/<filename>`) and referenced with relative Markdown links (`![diagram](Plan/.assets/diagram.png)`). When moving or renaming a page, keep its `<Page>/.assets/` folder paired with it.

## 4. Protected System Folders

Do **not** edit these folders directly:
- `.notes-editor/` — App metadata (e.g. `settings.json`, `favorites.json`, `devices/*.json`). Managed by Notes Editor and MCP tools.
- `.trash/` — Soft-deleted pages (`<id>/.item.json` + moved files) kept for 30 days so notes can be restored. Always use `trash_page` instead of permanently deleting files.
- `.git/` — Git internals (if cloned locally).
