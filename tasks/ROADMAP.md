# Roadmap

Claude (planner and reviewer) keeps this list. One task at a time; each task file is written after the previous one is merged. Order can change. Look and feel can be adjusted later.

## Done
001 Stage 0 gate · 002 Project skeleton · 003 Page names · 004 Page store · 005 Real files · 006 Page tree · 007 Editor with autosave · 008 Create, rename, delete · 009 Trash · 010 Move to… · 011 Device state · 012 Quick switcher · 013 Search · 014 Back / forward · 015 Markdown styling · 016 Lists · 017 Checkboxes · 018 Formatting shortcuts · 019 Folding · 020 Toggle blocks 1 · 021 Toggle blocks 2 · 022 Links · 023 Paste formatted text · 024 Find and replace · 025 Android toolbar · 026 Settings and shortcuts · 027 Notes folder and long paths · 028 Instant capture · 029 Welcome screen and GitHub setup · 030 Sync state and change detection · 031 GitHub client and sync run · 032 Three-way automatic merge · 033 Conflict screen · 034 Sync triggers, status, sync log · 035 Android sync on leave and reminder · 036 Second device · 037 Template repo and README · 038 Polish, performance check, release builds

## v1 complete (2026-12-06)
All v1 tasks are merged. Release builds: Windows NSIS installer and signed Android APK (see PR #38).

## V2
Features 1–4 from `docs/DECISIONS.md` section 2, ending with the V2 (`0.2.0`) polish & release build (task 047).

| # | Feature | Tasks | Status |
|---|---|---|---|
| 1 | Duplicate page + copy page out as formatted text | 039 Duplicate page · 040 Copy as formatted text | Done |
| 2 | `[[Page links]]`, kept correct on rename and move | 041 `[[Page links]]` core & duplicate options · 042 `[[Page links]]` editor & formatted copy | Done |
| 3 | Page history (read-only, from GitHub commits) | 043 Page history | Done |
| 4 | Images and attachments (images first; size limit) | 044 Binary files, page asset storage & binary GitHub sync · 045 Images in the editor · 046 Other attachments | Done |
| – | V2 polish & release builds (`0.2.0`) | 047 V2 polish & release builds | Done |

## V2 complete (2026-12-13)
All V2 tasks (039–047) are merged. Release builds (`0.2.0`): Windows NSIS installer (1.99 MB) and signed Android `aarch64` APK (6.48 MB) (see PR #47). All items from the previous "Later" list are fixed.

## V3
| # | Feature | Tasks | Status |
|---|---|---|---|
| 5 | Notion importer (HTML + Markdown `.zip`, `fflate`) | 048 Notion importer core · 049 Notion importer UI | Done |
| – | Editor polish (`0.2.0` feedback + Notion polish) | 050 Clean checkboxes, text menu & `/` slash menu, Notion polish | Done |
| – | Tab indentation & jump-free live preview | 051 Tab indentation & jump-free links, page links, images | Done |
| – | Search modal & Sidebar overhaul | 052 Search modal, Favorites, Recent, Trash, Settings footer, resizable sidebar | Done |
| – | Sidebar sub-pages & sync pause fix | 053 Expandable sub-pages in Favorites & Recent, pause auto-sync on mass-delete cancel | Done |
| – | Search, sidebar & Notion numbering polish | 054 Search hierarchy, Recent above Favorites, explicit Recent, disambiguator & Notion numbering | Done |
| – | Mass-delete confirmation details | 055 Show folder summary, uploading count & page list in mass-delete dialog | Done |
| – | Clean live-preview Markdown & Notion icon links | 056 Hide `**`/`*`/`~~`/`` ` ``/`# ` jump-free, disable IndentedCode, strip Notion icons in `[[Page links]]` | Done |
| – | Toggle Markdown formatting fix | 057 Disable `HTMLBlock` so bold, links & checkboxes work inside `<details>` toggles | Done |
| 6 | Google sign-in + Google Drive | 058 Prototype · 059 Auth & Drive client · 060 Drive sync engine · 061 Sign-in loopback & UI | Done |
| 7 | Remote MCP server (Cloudflare Workers + GitHub) | 062 MCP core & 8 GitHub tools · 063 Cloudflare Worker, OAuth 2.1 & deploy guide | Done |
| – | Paste a page path to open it | 064 Paste page path in Quick Switcher & Search | Done |
| – | Editable Markdown tables (Option A) | 065 Tables core · 066 Editable table widget & `/table` slash command · 067 Notion-style `⋯` & right-click table menu | Done |
| – | Sidebar drag-and-drop to move notes | 068 Drag pages in sidebar to reparent under another page or top level | Done |
| – | Notion-style note icons | 069 Synced `.notes-editor/icons.json`, emoji + monochrome SVG icon picker, default sidebar icon & header/switcher/search display | Done |
| – | Editable breadcrumb path bar | 070 Explorer-style editable breadcrumb (click empty space / hover edit icon to copy or paste-and-go) + right-click menu (`Copy path`, `Copy link`, `Edit path…`) · 071 Single-line breadcrumb with Notion-style `…` ancestor menu (desktop & mobile) | Done |
| 8 | Web version + public demo (Google Drive & GitHub only, no local-only mode; Cloudflare Pages / Workers) | 072 Web prototype · 073 Web platform layer · 074 Web Welcome, Demo & Personal `#/page/...` links · 075 Public `#/p/<id>` web links (Pages Functions + KV) · 076 Cloudflare Worker entry (`wrangler.jsonc`, `src/share/worker.ts`, CORS, `PUBLIC_SHARES_KV_ID` deploy helper) · 077 Share (Personal & Public links) on Windows & Android via synced `webUrl` · 078 Default Web app URL (`VITE_DEFAULT_WEB_APP_URL`), origin auto-update & compact Share footer | Done |
| – | Sync loading UX polish | 079 Clear non-blocking sync loading state on empty page & sidebar with spinning icons and `+ New page` action | Done |
| – | Checkbox UX polish | 080 Notion-style `[] ` checkbox shortcut + atomic/unbreakable checkbox prefix | In progress |

## Later
- (None right now)

