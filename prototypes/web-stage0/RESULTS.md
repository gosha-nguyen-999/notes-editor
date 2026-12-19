# Web Stage 0 Prototype — Feasibility & Deployment Report (Task 072)

## 1. Verdict
**GO.** All browser storage, token storage, `PageStore` compatibility, reload persistence, and GitHub REST API CORS checks passed with zero external dependencies and zero changes to `src/` or `src-tauri/`.

## 2. Platform-Layer Audit
Searching all `src/**/*.ts` and `src/**/*.tsx` files for `@tauri-apps` confirms the platform-layer rule from `docs/DECISIONS.md` section 3 is strictly upheld:
- `src/platform/index.ts` (lines 1–2: `@tauri-apps/api/core`, `@tauri-apps/api/event`)
- `src/platform/tauri-fs.ts` (line 1: `@tauri-apps/api/core`)

No core logic (`src/core/`), editor module (`src/editor/`), or UI component (`src/ui/`) imports Tauri directly. Swapping in a browser implementation inside `src/platform/` requires zero rewrites of the editor, sync engine, or UI.

## 3. Verification Results

### Automated unit tests (`tests/web-proto.test.ts`)
- `npx.cmd vitest run tests/web-proto.test.ts`: **5/5 passed**
  - `normalizeWebPath`: rejects empty paths (unless `allowEmpty`), leading/trailing `/`, `..`, `.`, `\`, and NUL/control characters.
  - `WebFileSystemProto`: text UTF-8 (Vietnamese + emoji), binary `Uint8Array` isolation, folder subtree rename, case-only rename, overwrite refusal, `listAll`, `readManyText`, `remove` (file vs non-empty folder), and `clearAll()`.
  - Real `PageStore` (`src/core/pages.ts`) end-to-end: create, nest, move, `[[Page link]]` remap, and `listTree()` all work unmodified over `WebFileSystemProto`.
  - `WebTokenStoreProto`: namespaced `localStorage` keys (`notes-editor:token:`), strict `accountKey` validation, `clearAll()` leaves unrelated keys intact, never logs tokens.
  - GIS helpers (`buildGisTokenRequest`, `parseGisTokenResponse`, `isGisTokenExpired`): validates client ID, requests `GOOGLE_DRIVE_SCOPES`, computes expiry with 60 s skew buffer, and surfaces popup/denial errors cleanly.

### Live headless Chrome gate (`prototypes/web-stage0/index.html` via Vite)
1. **IndexedDB (`BrowserIdbKvStore` + `WebFileSystemProto` + real `PageStore`):**
   - PASS: UTF-8 Vietnamese + emoji (`Học tập/Phở.md`) round-trip.
   - PASS: Binary `Uint8Array` round-trip (`Học tập/.assets/pic.png`) with caller buffer isolation.
   - PASS: Real `PageStore` create / nest / move / `[[Page link]]` remap over native IndexedDB.
2. **Full page reload persistence:**
   - PASS: IndexedDB file (`ReloadCheck/Phở.md`) and namespaced `localStorage` token survived `Page.reload`, while an unrelated `localStorage` key remained untouched.
3. **Direct browser GitHub REST API CORS:**
   - PASS: `GET https://api.github.com/repos/octocat/Hello-World` returned `HTTP 200` directly from the browser (`default_branch=master`) with no proxy or relay server required.

## 4. Deployment & Google Cloud Setup

### Cloudflare Pages (static hosting — zero backend)
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Hosting tier:** Cloudflare Pages free tier (unlimited static bandwidth, automatic HTTPS, custom domain support).
- **SPA / security headers:** Serve over HTTPS only; keep `<details>`/`<summary>` as the only rendered HTML (all other HTML in notes stays escaped text, protecting tokens in `localStorage` from XSS).

### Google Cloud Web OAuth Client (GIS popup flow — zero client secret)
1. In Google Cloud Console → **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
2. Add **Authorized JavaScript origins** (e.g. `https://<your-pages-domain>`, plus `http://127.0.0.1:5173` / `http://localhost:5173` for local dev). No redirect URI or client secret is needed for Google Identity Services (`google.accounts.oauth2.initTokenClient`).
3. Provide the public Web Client ID via Vite env (`VITE_GOOGLE_WEB_CLIENT_ID`) at build time — never commit private tokens or secrets.
4. **Access token lifetime & UX:** GIS browser access tokens expire after ~1 hour (and there are no long-lived browser refresh tokens without a backend). Use `isGisTokenExpired(expiresAtMs, now, 60_000)` before Drive sync; attempt a silent/cached check first and surface a clean 1-click **"Reconnect Google"** prompt when expired, leaving local IndexedDB edits intact.

### Browser limits (to document in README)
- Sync runs only while the browser tab is open.
- Clearing site data / browser storage deletes the local IndexedDB copy and tokens (synced copies in GitHub / Google Drive remain safe).
- Tokens live in browser `localStorage` (not OS Credential Manager / Android Keystore); users should avoid untrusted browser extensions and use fine-grained repo-scoped GitHub tokens.
- No global instant-capture shortcut or local OS folder picker on the web.

## 5. Checklist for Tasks 073 & 074

### Task 073 — Web platform layer (`src/platform/`)
- [ ] Add runtime detection (`isTauriRuntime()` checking `window.__TAURI_INTERNALS__`).
- [ ] Promote `BrowserIdbKvStore` + `WebFileSystem` (separate `notes` and `device` IndexedDB stores) and `WebTokenStore` into `src/platform/web-fs.ts` and `src/platform/web-platform.ts`.
- [ ] Route `notesFileSystem()`, `deviceFileSystem()`, `saveToken`/`loadToken`/`clearToken`, `openExternal` (`window.open(..., "_blank", "noopener,noreferrer")`), `openAttachment` (Blob URL open/download with blocked-extension check), `copyText`/`copyFormatted` (browser clipboard fallbacks), and no-op native desktop/Android hooks (`getNotesRoot` returning `"Browser storage"`, tray/quit/reminder/capture no-ops) through `src/platform/index.ts`.
- [ ] Wire browser Google GIS popup token acquisition (`initTokenClient`) into the Google auth path when running on web, with 1-click reconnect when expired.
- [ ] Add unit tests covering web runtime routing and `WebFileSystem` / `WebTokenStore`.

### Task 074 — Web Welcome screen, Demo mode & Deploy docs
- [ ] Update Welcome/onboarding on web (`!isTauriRuntime()`): offer **Continue with Google**, **Connect GitHub**, and **Try demo** (hide local-only "This device only" mode and "Notes folder…" on web).
- [ ] Implement Demo mode seeded with sample notes in IndexedDB, with a subtle banner offering **Reset demo** (`clearAll()` + re-seed) and **Connect my account** (Google Drive or GitHub).
- [ ] Document Web limits, Cloudflare Pages deployment (`npm run build` → `dist`), and Google Cloud Web OAuth Client setup in `README.md`.
- [ ] Remove `prototypes/web-stage0/` once production `src/platform/` web support is merged (or keep/archive as decided by planner).
