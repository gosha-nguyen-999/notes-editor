# Notes Editor: Session Handoff

Updated: **15 Dec 2026** (head commit `33633ce`, after Task 056 merged and Windows installer `0.2.0+056` built).

Read this file first, then [AGENTS.md](../AGENTS.md), [tasks/ROADMAP.md](../tasks/ROADMAP.md), and `C:\Claude\.claude\review\README.md`.

---

## 1. Roles, Folders & Environment

Two agents work on this repo in separate worktrees:
- **Planner & Reviewer** (this role): `C:\Claude\notes-editor-claude` on branch `main-claude`.
  - Push to `main`: `git pull --rebase origin main; git push origin main-claude:main`
  - Review a PR: `git fetch origin; git checkout --detach origin/task-NNN`, then return via `git checkout main-claude`.
  - Never edit files in `C:\Claude\notes-editor` or push to the implementer's branches.
  - When a PR passes review ("ready to merge"), post a `Review (Claude)` comment via `gh pr comment N --body-file <file>`, merge immediately (`gh pr merge N --merge --delete-branch`), mark the task & `tasks/ROADMAP.md` as `Done`, and push.
- **Implementer**: `C:\Claude\notes-editor` (creates `task-NNN` branches, implements tasks, takes screenshots in `tasks/screenshots/NNN/`, opens PRs, **never edits `tests/` or `src-tauri/tests/`**).

### Windows PowerShell 5.1 commands
PowerShell execution policy blocks `npx.ps1` / `npm.ps1` — always use `npx.cmd` and `npm.cmd`, and chain with `;` (not `&&`):
- **Vitest (all 61 files, 731 tests):** `npx.cmd vitest run --config C:/Claude/.claude/review/vitest.review.config.mts`
- **TypeScript typecheck:** `npx.cmd tsc -p C:/Claude/.claude/review/tsconfig.review.json`
- **Rust tests (34 passed, 1 ignored):** `npm.cmd run test:rust`
- **Build Windows installer:** `npm.cmd run tauri build`
  - Output: `src-tauri\target\release\bundle\nsis\Notes Editor_0.2.0_x64-setup.exe`
  - Copy to shared folder: `C:\Claude\Shared\Notes Editor_0.2.0+NNN_x64-setup.exe`
- **Build Android debug APK (`aarch64`):** `npm.cmd run tauri android build -- --apk --debug --target aarch64`

---

## 2. Current State (as of Task 056)

- **v1 (`0.1.0`, Tasks 001–038):** Complete.
- **V2 (`0.2.0`, Tasks 039–047):** Complete (duplicate page, copy as formatted text, `[[Page links]]`, GitHub page history, images & attachments, release builds).
- **V3 completed (Tasks 048–056):**
  - `048–049`: Notion importer (HTML + Markdown `.zip` via `fflate`) + import dialog UI.
  - `050`: Clean checkboxes (hide `- ` on bullet checkboxes), floating `SelectionMenu`, `/` `SlashMenu`, Notion `<aside>` callouts & subfolder `.zip` attachments.
  - `051`: Tab (`\t`) indentation for lists/checklists (+ Notion importer), jump-free Option A links (web links, autolinks, bare URLs, `[[Page links]]`) and local images (raw `![](...)` hidden, cursor on new line below after paste/insert).
  - `052`: Centered/full-screen Search modal + `🔍 Search` sidebar button, synced Favorites (`.notes-editor/favorites.json`, default 15 + unpersisted "See more"), Recent (10), Trash section with icon, bottom-footer `⚙ Settings` + Sync status, resizable desktop sidebar (`200–480px`, persisted in `device-state.json`), compact `10px` tree indentation.
  - `053`: Expandable sub-pages in Favorites & Recent + parent disambiguator for duplicate titles; pause auto-sync on `mass-delete` / `auth` errors so Cancel stops nagging.
  - `054`: Recent above Favorites, explicit Recent tracking (`DeviceState.recent`, Clear / hover `×`), disambiguator never crushes main title, Search modal visual hierarchy (tail breadcrumbs, left-bordered `<mark>` snippets), Notion numbered-list import fix (HTML `<ol start>` + Markdown per-level renumbering).
  - `055`: Mass-delete confirmation dialog details (uploading count banner, folder summary chips, scrollable list of exact deleting page paths).
  - `056`: Jump-free hidden Markdown markers (`**`, `*`, `~~`, inline `` ` ``, ATX `# ` with trailing space), disabled legacy `IndentedCode`, stripped Notion icon `![](https://app.notion.com/icons/...)` from `[[Page link]]` labels.
- **Latest Windows installer:** `C:\Claude\Shared\Notes Editor_0.2.0+056_x64-setup.exe`.

---

## 3. Immediate Next Task Ready to Plan (Task 057)

**Bug diagnosed right before handoff (not planned yet):**
- Inside `<details>` / `<summary>` toggle blocks that have **no blank line** after `<summary>...</summary>` (which is how Notion Markdown exports toggles), CommonMark's `HTMLBlock` rule swallows the entire toggle body until the next blank line as raw HTML.
- Symptom: bold (`- **Problem**`, `3. **Product you're proud of**-`), bare URLs (`https://www.canva.com/...`), and checkboxes inside those toggles all render as plain unformatted text.
- **Exact fix (1 line + tests):**
  - In `src/editor/md-style.ts` `markdownExtension()`, change:
    ```ts
    extensions: [{ remove: ["IndentedCode"] }]
    ```
    to:
    ```ts
    extensions: [{ remove: ["IndentedCode", "HTMLBlock"] }]
    ```
  - Add tests confirming `<details>\n<summary>Title</summary>\n- **Problem**\n3. **Product you're proud of**-\n1. https://example.com\n</details>` formats `md-strong`, hides `**`, parses links, and keeps `tests/md-style.test.ts` (including `<details>\n<summary>Hi</summary>\n\nbody\n\n</details>`) 100% green.
  - Fixes all existing notes automatically on load — **no re-import needed**.

*(Note for the user: after Task 057 is built, doing one clean re-import of their Notion export will also fix previously imported numbered lists from 054 and Notion icon links from 056.)*

---

## 4. Remaining V3 Roadmap (after polish)

From `tasks/ROADMAP.md` & `docs/DECISIONS.md`:
- **Feature 6:** Google sign-in + Google Drive sync *(plan a throwaway prototype task first per `AGENTS.md`)*.
- **Feature 7:** Web version + public demo *(plan a throwaway prototype task first per `AGENTS.md`)*.

---

## 5. Key Rules & User Preferences

- **50% weekly quota cap:** stop all activities immediately if weekly usage hits 50% and re-confirm with the user.
- **No agent-polling crons:** never schedule recurring agent timers; see `C:\Claude\.claude\review\WAITING-GUIDE.md` and `SCRIPT-CRON-GUIDE.md`.
- **Notes are private:** never use a real notes repo or real token in code, tests, screenshots, or logs.
- **File access:** stay inside `C:\Claude`. On `D:\`, `E:\`, `F:\` only list folders, never read file contents (except `D:\Ubuntu shared folder`).
- **Jump-free live preview (Option A):** user strongly dislikes layout jumping when the cursor enters links, formatting, or images. Keep raw Markdown hidden and use popups/forms/shortcuts to edit.
- **Keep v1 tests & data backwards-compatible:**
  - `tests/settings.test.ts`, `tests/device-state.test.ts`, `tests/md-style.test.ts`, `tests/lists.test.ts`, `tests/search.test.ts` have strict `toEqual` checks. Keep new `DeviceState` fields optional (omitted when empty/default), and store synced workspace metadata in `.notes-editor/*.json` (automatically synced by `sync-plan.ts`).
- **Communication:** concise, explain trade-offs + give one recommendation before implementing product choices, and don't assume unconfirmed decisions.
- **Check test file TypeScript types before committing new tests:** run `npx.cmd tsc -p C:/Claude/.claude/review/tsconfig.review.json` when planning tasks that mock interfaces like `SyncResult` or `Remote` (since the implementer is not allowed to edit `tests/`).

---

## 6. Copy-Paste Prompt for Next Account

> You are the Planner and Reviewer. Read `AGENTS.md`, `docs/HANDOFF.md`, `tasks/ROADMAP.md`, and `C:\Claude\.claude\review\README.md`, then confirm you're ready to plan Task 057 (disabling `HTMLBlock` in `md-style.ts` so formatting and links work inside `<details>` toggles).
