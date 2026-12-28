# Notes Editor

A fast, lightweight, local-first personal notes app built around **plain Markdown files** — with nested pages, collapsible toggles, editable tables, and cross-device sync to your own **Google Drive** or private **GitHub repository**. Runs natively on **Windows** (~2 MB installer), **Android** (~6.5 MB APK), and the **Web** (zero-backend static SPA + Cloudflare Workers).

**[Try the live Web Demo](https://notes-editor.leyton-shee193.workers.dev)** · **[Download Windows & Android Releases](https://github.com/gosha-nguyen-999/notes-editor/releases)** · **[Deploy Your Own Web Copy](docs/WEB-DEPLOY.md)**

![Notes Editor workspace with nested pages, icons, checkboxes, page links, editable Markdown tables, and toggles](tasks/screenshots/074/02-web-demo-workspace.png)

---

## Why build this?

Modern note apps like Notion are great to write in, but slow to open and lock your notes inside proprietary block databases. **Notes Editor** keeps the clean, jump-free writing feel while storing every note as a standard `.md` file you completely own — fast offline, trivial to back up, and directly readable by scripts or AI coding assistants.

## Key Features

- **Jump-free live Markdown editor (CodeMirror 6):** Hides raw Markdown syntax (`**`, `*`, `~~`, `` ` ``, `# `, link URLs, images) cleanly without layout jumping when moving the cursor, plus smart `Home`/`End` navigation, `/` slash commands, floating selection formatting menu, checklists, `<details>` toggle blocks, and **inline editable Markdown tables** with Notion-style row/column controls.
- **Nested pages & effortless navigation:** Unlimited folder-backed nested pages, sidebar drag-and-drop reparenting, Notion-style synced note icons (emoji + monochrome SVG), editable Explorer-style single-line breadcrumb path bar, `[[Page links]]` kept valid across renames/moves, Favorites, Recent, Quick Switcher (`Ctrl+P`), and accent-insensitive full-text search (`Ctrl+Shift+F`).
- **Offline-first sync (GitHub & Google Drive):** Three-way line-level automatic merge (`node-diff3`) with an interactive side-by-side conflict resolver, mass-delete safety guard, binary image & attachment sync (`<Page>/.assets/`), synced soft-delete Trash, and read-only page history.
- **Web version + public sharing links:** Full browser app backed by IndexedDB + Web Google Identity Services (GIS) + GitHub REST API, with two link types:
  - **Personal links (`#/page/...`)** — owner-only bookmarks that require sign-in.
  - **Public links (`#/p/<id>`)** — read-only snapshots stored in Cloudflare Workers KV (SHA-256–hashed capability tokens, XSS-sanitized renderer), manageable from Web, Windows, and Android.
- **Notion importer:** One-click client-side import for Notion HTML and Markdown `.zip` exports (preserving nested pages, toggles, checklists, callouts, images, and attachments via `fflate`).
- **Remote MCP server for AI assistants:** Zero-dependency Cloudflare Worker in [`mcp-server/`](mcp-server/README.md) with Bearer auth (read-only & read-write scopes) and stateless OAuth 2.1 + PKCE for Claude.ai, Claude Code, Antigravity, and Gemini CLI.

<details>
<summary>More screenshots (Share dialog & read-only Public shared note)</summary>

![Read-only public shared note view](tasks/screenshots/075/02-public-note-view.png)

![Share dialog with personal and public links](tasks/screenshots/078/01-share-dialog-compact-footer.png)

</details>

---

## Architecture & Engineering Highlights

| Layer | Technology | Notes |
| --- | --- | --- |
| **Desktop & Mobile Shell** | **Tauri 2** (Rust) | Thin native layer for atomic file I/O, Windows Credential Manager / Android Keystore token storage, >260-char Windows paths, global instant-capture shortcut, and Android sync reminders |
| **Frontend & Editor** | **React 19**, **TypeScript**, **CodeMirror 6**, vanilla CSS | Strictly isolated platform boundary (`src/platform/`) — UI and `src/core/` never call Tauri directly, enabling seamless Desktop, Android, and Web builds from one codebase |
| **Web Runtime & Sharing** | **IndexedDB**, **Cloudflare Workers** + **KV** | Static SPA assets served at the edge; `/api/share/*` Worker handler with SHA-256 token hashing and CORS |
| **AI Integration** | **MCP** (Streamable HTTP + OAuth 2.1 PKCE) | Batched GraphQL blob reads for fast search across GitHub-backed notes (`mcp-server/`) |
| **Footprint & Quality** | **~2.05 MB** Windows installer · **~6.56 MB** Android APK | **85 Vitest test suites (872 tests)** + **35 Rust tests** covering sync, 3-way merge, storage safety, editor behavior, sharing, and MCP |

---

## Getting Started

### Desktop (Windows) & Mobile (Android)
1. Download the latest installer (`.exe`) or signed APK (`.apk`) from [GitHub Releases](https://github.com/gosha-nguyen-999/notes-editor/releases).
2. Choose **This device only**, **Continue with Google** (Google Drive), or **Sync with GitHub** (start from the [notes template](https://github.com/gosha-nguyen-999/notes-template) as a **Private** repo and paste a fine-grained GitHub token scoped to that repo with `Contents: Read and write`).

### Web Version & Self-Hosting
Try the [live web demo](https://notes-editor.leyton-shee193.workers.dev) (**Try demo**, **Continue with Google**, or **Sync with GitHub** — no local-only mode on web).

- **Web limits:** Sync runs while the tab is open, clearing browser site data removes your local cache and saved sign-in, tokens live in browser storage rather than an OS keychain, and Google GIS web sessions expire after ~1 hour (prompting a quick reconnect).
- See [`docs/WEB-DEPLOY.md`](docs/WEB-DEPLOY.md) to deploy your own copy on **Cloudflare Workers** or **Cloudflare Pages** (including `VITE_GOOGLE_WEB_CLIENT_ID` and `PUBLIC_SHARES_KV_ID`).

### Using AI Agents with Your Notes (MCP)
See [`mcp-server/README.md`](mcp-server/README.md) to deploy the Remote MCP server on Cloudflare Workers. Always use a dedicated fine-grained token scoped strictly to your notes repository, consider starting read-only (`MCP_RO_TOKEN`), and never store passwords or secrets in your notes.

---

## Development

```bash
npm install          # install dependencies
npm run dev          # run the Windows Tauri app in dev mode
npm run dev:vite     # run the web version locally (http://localhost:1420)
npm run build        # type-check and build the static web bundle (dist/)
npm test             # run the Vitest test suite
npm run test:rust    # run the Rust unit & filesystem tests
npm run typecheck    # run TypeScript type checking
```

Release builds:

```bash
npm run tauri build                                   # Windows NSIS installer
npm run tauri android build -- --apk --target aarch64 # Android APK (aarch64)
```

### Project Docs
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — architecture & product decisions
- [`docs/NOTES-FORMAT.md`](docs/NOTES-FORMAT.md) — on-disk Markdown & folder layout spec
- [`docs/WEB-DEPLOY.md`](docs/WEB-DEPLOY.md) — Cloudflare Workers / Pages deployment guide
- [`tasks/ROADMAP.md`](tasks/ROADMAP.md) — completed task history (Tasks 001–079)

## License

[MIT](LICENSE)
