# Task 075: Public Web Links (Cloudflare Pages Functions + KV Read-Only Snapshots)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Add the second web link type — **Public links** (read-only page snapshots visible to anyone with the link) — alongside **Personal links** (owner-only `#/page/...` from Task 074), keeping the design simple and working identically for both **Google Drive** and **GitHub** while keeping real notes private:
1. **Cloudflare Pages Functions + KV backend:** `src/share/handler.ts` + `functions/api/share/[[id]].ts` storing read-only snapshots in Cloudflare KV (`PUBLIC_SHARES` binding) with SHA-256–hashed per-share capability tokens (`editToken`).
2. **Synced share registry:** `.notes-editor/shares.json` (`src/core/public-shares.ts`) automatically synced across devices via existing `isSyncedPath`, remapped on page rename/move.
3. **Share dialog (`src/ui/ShareDialog.tsx`):** simple two-section dialog showing **Personal link (only you)** and **Public link (anyone with the link)** with **Make public**, **Copy public link**, **Update**, and **Turn off**.
4. **Public read-only note viewer (`src/ui/PublicNoteView.tsx`):** opening `#/p/<id>` renders the shared snapshot cleanly (headings, checkboxes, links, toggles, and Markdown tables, XSS-safe) with zero login required.
5. **Deploy docs (`docs/WEB-DEPLOY.md`):** concise instructions for binding the `PUBLIC_SHARES` KV namespace in Cloudflare Pages.

Windows and Android Tauri behavior stays unchanged.

## Read first
- `src/core/web-links.ts` (Task 074 personal link helpers).
- `src/core/page-icons.ts` and `src/core/sync-plan.ts` (pattern for `.notes-editor/*.json` synced metadata stores).
- `src/editor/copy-formatted.ts` (`markdownToFormatted`) and `src/editor/tables.ts` (`findMarkdownTables`).
- `src/ui/PageView.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`, `src/ui/App.css`.
- `docs/WEB-DEPLOY.md`.
- `AGENTS.md` (zero new dependencies; never edit `tests/`; never log tokens; no real repos/notes).

## Steps

### 1. Extend `src/core/web-links.ts` with public share URL helpers
- Export:
  - `PUBLIC_SHARE_HASH_PREFIX = "#/p/"`
  - `SHARE_ID_RE = /^[A-Za-z0-9_-]{8,32}$/`
  - `isValidShareId(id: string): boolean`
  - `buildPublicShareHash(shareId: string): string` — returns `"#/p/<shareId>"` if `isValidShareId(shareId)`, otherwise `""`.
  - `parsePublicShareHash(hash: string): string | null` — accepts `"#/p/<id>"` or `"/p/<id>"`, returns `<id>` if valid against `SHARE_ID_RE`, otherwise `null`.
  - `buildPublicShareUrl(currentUrl: string, shareId: string): string` — strips any existing `#...` fragment and appends `buildPublicShareHash(shareId)` (returns base URL if invalid).

### 2. Create `src/core/public-shares.ts` (share metadata store + client API + safe HTML renderer)
- Export constants & types:
  - `PUBLIC_SHARES_PATH = ".notes-editor/shares.json"`
  - `MAX_PUBLIC_SHARE_BYTES = 512 * 1024` (512 KiB)
  - `PublicShareRecord` (`{ id: string; editToken: string; updatedAt: string }`)
  - `PublicSharesData` (`{ version: 1; shares: Record<string, PublicShareRecord> }`)
  - `PublicShareSnapshot` (`{ id: string; title: string; icon: string | null; markdown: string; updatedAt: string }`)
- Pure metadata helpers (matching `src/core/page-icons.ts` conventions):
  - `emptyPublicShares(): PublicSharesData`
  - `parsePublicShares(raw: string | null): PublicSharesData` (ignores invalid records: validates `isValidShareId(id)`, non-empty string `editToken`, non-empty string `updatedAt`)
  - `serializePublicShares(data: PublicSharesData): string` (sorted keys, trailing newline)
  - `getPublicShare(data: PublicSharesData, path: string): PublicShareRecord | null`
  - `setPublicShare(data: PublicSharesData, path: string, record: PublicShareRecord | null): PublicSharesData`
  - `remapPublicSharesInside(data: PublicSharesData, from: string, to: string): PublicSharesData`
  - `forgetPublicSharesInside(data: PublicSharesData, ancestor: string): PublicSharesData`
  - `prunePublicSharesToTree(data: PublicSharesData, tree: TreeNode[]): PublicSharesData`
  - `PublicSharesStore` (`load()`, `save(data)`) reading/writing `PUBLIC_SHARES_PATH` on `FileSystem`.
- Client API helpers (accept optional `fetchImpl?: typeof fetch` for unit testing; never log `editToken`):
  - `createPublicShare(params: { baseUrl?: string; title: string; icon: string | null; markdown: string }, fetchImpl?: typeof fetch): Promise<{ id: string; editToken: string; updatedAt: string }>` (`POST /api/share`)
  - `updatePublicShare(params: { baseUrl?: string; id: string; editToken: string; title: string; icon: string | null; markdown: string }, fetchImpl?: typeof fetch): Promise<{ updatedAt: string }>` (`PUT /api/share/<id>` with `Authorization: Bearer <editToken>`)
  - `deletePublicShare(params: { baseUrl?: string; id: string; editToken: string }, fetchImpl?: typeof fetch): Promise<void>` (`DELETE /api/share/<id>` with `Authorization: Bearer <editToken>`)
  - `fetchPublicShare(params: { baseUrl?: string; id: string }, fetchImpl?: typeof fetch): Promise<PublicShareSnapshot | null>` (`GET /api/share/<id>` — returns `null` on HTTP 404, throws descriptive `Error` on non-OK/network failure).
- Safe read-only Markdown → HTML renderer:
  - `renderPublicMarkdownHtml(markdown: string): string`
  - Renders Markdown tables (using `findMarkdownTables` from `../editor/tables`) as clean `<table><thead>…</thead><tbody>…</tbody></table>` with escaped cell text, and renders non-table segments using `markdownToFormatted` from `../editor/copy-formatted` (which safely escapes raw HTML, blocks unsafe `javascript:`/`data:` links, renders headings/lists/checkboxes/toggles, and turns `[[Private/Path|Label]]` into plain display text without leaking private paths).
  - Must NEVER allow raw `<script>`, `<img onerror=...>`, or `javascript:` URLs in output HTML!

### 3. Create Cloudflare Pages Function handler (`src/share/handler.ts` + `functions/api/share/[[id]].ts`)
- **`src/share/handler.ts`** (pure Web Standard `Request`/`Response` + `crypto.subtle` + injectable KV store):
  - Export:
    - `ShareKvStore` (`get(key: string): Promise<string | null>`, `put(key: string, value: string): Promise<void>`, `delete(key: string): Promise<void>`)
    - `MemoryShareKvStore` (in-memory `Map`-backed implementation for tests)
    - `handleShareRequest(request: Request, kv: ShareKvStore | null): Promise<Response>`
  - Behavior:
    - If `kv === null`: return `503` JSON `{ error: "Public sharing is not configured on this server (missing PUBLIC_SHARES KV binding)." }`.
    - Key format in KV: `share:<id>`.
    - Stored KV JSON: `{ id, title, icon, markdown, updatedAt, editTokenHash }` where `editTokenHash` is the lowercase hex SHA-256 digest of `editToken` (using `crypto.subtle.digest("SHA-256", ...)`). **Never store plaintext `editToken` in KV, and never include `editTokenHash` in `GET` responses.**
    - `POST /api/share`:
      - Parses JSON `{ title, icon, markdown }`. Validates `title` (non-empty trimmed string ≤ 200 chars), `markdown` (string, UTF-8 byte length ≤ `MAX_PUBLIC_SHARE_BYTES`), `icon` (`null`/omitted or string ≤ 64 chars). Returns `400` on invalid body or `413` if `markdown` exceeds `MAX_PUBLIC_SHARE_BYTES`.
      - Generates random base64url `id` (16 chars) and `editToken` (32 random bytes base64url) via `crypto.getRandomValues`.
      - Stores snapshot + `editTokenHash` in KV and returns `201` `{ id, editToken, updatedAt }`.
    - `GET /api/share/<id>`:
      - Validates `isValidShareId(id)` (`400` if invalid).
      - Reads `share:<id>` from KV (`404` if missing).
      - Returns `200` `{ id, title, icon, markdown, updatedAt }` with `Cache-Control: no-store`.
    - `PUT /api/share/<id>`:
      - Validates `id` (`400`) and `Authorization: Bearer <token>` (`401` if missing).
      - Reads `share:<id>` (`404` if missing), hashes provided token with SHA-256 and compares with constant-time byte/char check (`403` on mismatch).
      - Validates updated `{ title, icon, markdown }` (`400` / `413`), updates KV with new `updatedAt`, returns `200` `{ id, updatedAt }`.
    - `DELETE /api/share/<id>`:
      - Validates `id` (`400`) and `Authorization: Bearer <token>` (`401` if missing).
      - Reads `share:<id>` (`404` if missing), verifies SHA-256 token hash (`403` on mismatch), deletes `share:<id>` from KV, returns `200` `{ deleted: true }`.
    - Unsupported methods return `405`. All JSON responses include `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff`.
- **`functions/api/share/[[id]].ts`**:
  - Thin Cloudflare Pages Function `onRequest(context)` forwarding `context.request` and `context.env?.PUBLIC_SHARES ?? null` to `handleShareRequest`!

### 4. Create `src/ui/ShareDialog.tsx` and `src/ui/PublicNoteView.tsx`
- **`src/ui/ShareDialog.tsx`:**
  - Clean modal dialog (Escape / backdrop click closes) with two clear sections:
    1. **Personal link (only you)** — read-only personal URL (`#/page/...`) + **Copy link** button + note `"Only visible when signed into your account."`
    2. **Public link (anyone with the link)**:
       - If in **Demo mode** (`isDemo === true`): show a clean note `"Sign in with Google Drive or GitHub to create public links."` (no KV writes from anonymous demo mode).
       - If **not public yet**: note `"Publishes a read-only snapshot of this page. Anyone with the link can view it. Other notes stay private."` + **Make public** button.
       - If **already public**: read-only public URL (`#/p/<id>`) + **Copy public link** button, `"Last updated …"` timestamp, **Update** button (pushes current note snapshot), and **Turn off** button (deletes snapshot from KV and removes share record).
       - Inline error message if any API request fails (e.g., `503` when KV is not configured or offline).
- **`src/ui/PublicNoteView.tsx`:**
  - Read-only public page view rendered when visiting `#/p/<id>`:
    - Minimal header bar: `"Notes Editor"` title, subtle `"Public read-only snapshot"` pill, and `"Open app"` button (clears `#/p/...` hash so the visitor can sign in or try demo).
    - Main reading column: page icon (`PageIcon`), page title (`<h1>`), `"Updated …"` date, and sanitized HTML rendered from `renderPublicMarkdownHtml(snapshot.markdown)` styled cleanly (tables, checkboxes, toggles, code blocks, links opening in new tab with `rel="noopener noreferrer"`).
    - Loading state, Not Found state (`"This public link is no longer available."`), and Network Error state (with **Try again** button).

### 5. Wire Public Viewer, Share Dialog & Synced Shares in `src/ui/App.tsx`, `PageView.tsx`, `RowMenu.tsx`, `App.css`
- **Public viewer route (`App.tsx`):**
  - Track `publicShareId` from `isWebRuntime() ? parsePublicShareHash(window.location.hash) : null` and update it on `hashchange`.
  - When `isWebRuntime() && publicShareId !== null`, render `<PublicNoteView shareId={publicShareId} onOpenApp={...} />` immediately (before login/welcome checks — works completely signed out!).
- **Synced share records (`App.tsx`):**
  - Load `PublicSharesStore` on startup / after sync (alongside `PageIconsStore`).
  - On page rename/move: call `remapPublicSharesInside` and save.
  - On page delete/trash: call `forgetPublicSharesInside` and save.
  - On web sign-out / demo reset: clear in-memory `publicSharesData`.
- **Share button & menu (`PageView.tsx`, `RowMenu.tsx`, `App.tsx`):**
  - On web (`isWebRuntime()`), show a compact **Share** button in `PageView`'s header `rightSlot` (with a small subtle green/accent indicator when the open page currently has a public link!) and `"Share…"` in `RowMenu.tsx`.
  - Clicking **Share** opens `ShareDialog` for that page (flushing autosave first so **Make public** / **Update** always publishes the latest edits!).
  - Desktop/Android (`!isWebRuntime()`): `onOpenShare` is `undefined`, so desktop/Android UI stays 100% unchanged.
- **Styling (`src/ui/App.css`):**
  - Clean styles for `.share-dialog`, `.share-section`, `.share-url-row`, `.public-note-page`, `.public-note-header`, `.public-note-body` (clean typography, tables, toggles, checkboxes, links, responsive on mobile).

### 6. Update `docs/WEB-DEPLOY.md`
- Add a **Public links (Cloudflare Pages Functions + KV)** section explaining how to create a KV namespace and bind it as `PUBLIC_SHARES` in Cloudflare Pages (**Settings → Functions → KV namespace bindings**), noting that `functions/api/share/[[id]].ts` deploys automatically with Cloudflare Pages and how **Make public / Update / Turn off** work.

## Screenshots
Save in `tasks/screenshots/075/`:
1. `01-share-dialog.png` — The **Share** dialog open in the web app showing both **Personal link** and **Public link** sections.
2. `02-public-note-view.png` — The read-only **Public note view** (`#/p/...`) rendering a shared snapshot (with heading, checkboxes, table, and toggle) cleanly in the browser (you may mock `/api/share/...` in dev preview or via Playwright route interception during screenshot capture — never commit mock hacks to production code!).

## Tests
`tests/public-web-links.test.ts` covers:
- `buildPublicShareHash`, `parsePublicShareHash`, `buildPublicShareUrl`, `isValidShareId`.
- `PublicSharesStore` & helpers (`parsePublicShares`, `serializePublicShares`, `setPublicShare`, `remapPublicSharesInside`, `forgetPublicSharesInside`, `prunePublicSharesToTree`, `isSyncedPath(PUBLIC_SHARES_PATH)`).
- `handleShareRequest` full lifecycle against `MemoryShareKvStore`: `POST` → `GET` → `PUT` (auth checks: missing token 401, wrong token 403, valid token 200) → `DELETE` (401/403/200) → subsequent `GET` returns 404; verifies plaintext `editToken` is NEVER stored in KV and `editTokenHash` is NEVER returned by `GET`; verifies `413` on oversized payload and `503` when KV is `null`.
- Client helpers (`createPublicShare`, `fetchPublicShare`, `updatePublicShare`, `deletePublicShare`) wired directly to `handleShareRequest`.
- `renderPublicMarkdownHtml`: headings, tables, toggles, checkboxes, `[[Private/Path|Label]]` stripping private path, and XSS sanitization (`<script>`, `<img onerror>`, `javascript:` links all neutralized).
- UI & docs wiring checks (`ShareDialog.tsx`, `PublicNoteView.tsx`, `functions/api/share/[[id]].ts`, `App.tsx`, `docs/WEB-DEPLOY.md`).

Run:
- `npx vitest run tests/public-web-links.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Password-protected links, expiring links, custom slugs, comments, or collaborative public editing (only personal + public read-only links).
- Uploading binary page images/attachments to KV (keep public snapshots lightweight plain-markdown text; images can be revisited later if needed).
- Any new npm or Cargo dependencies.

## Done when
- [x] `src/core/web-links.ts` implements `PUBLIC_SHARE_HASH_PREFIX`, `isValidShareId`, `buildPublicShareHash`, `parsePublicShareHash`, and `buildPublicShareUrl`.
- [x] `src/core/public-shares.ts` implements `.notes-editor/shares.json` helpers/store, API client helpers, and XSS-safe `renderPublicMarkdownHtml` (including tables and toggles).
- [x] `src/share/handler.ts` + `functions/api/share/[[id]].ts` implement `POST`/`GET`/`PUT`/`DELETE` with SHA-256 token hashing and clean `503` fallback when KV is unbound.
- [x] `src/ui/ShareDialog.tsx` and `src/ui/PublicNoteView.tsx` are implemented and wired in `App.tsx`, `PageView.tsx`, and `RowMenu.tsx` (web-only, desktop/Android unchanged).
- [x] `docs/WEB-DEPLOY.md` documents binding `PUBLIC_SHARES` KV on Cloudflare Pages.
- [x] Screenshots saved in `tasks/screenshots/075/`.
- [x] `tests/public-web-links.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
