# Task 077: Share (Personal & Public Links) on Windows and Android via Synced Web URL

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Bring the exact same **Share** dialog (Personal `#/page/...` links + Public `#/p/<id>` links with **Make public / Copy public link / Update / Turn off**) and **Copy web link** menu action to **Windows and Android** apps — not just the Web version:
1. Store the deployed Web app URL in synced `.notes-editor/shares.json` (`webUrl?: string`) so it syncs automatically across Web, Windows, and Android without breaking any existing `.notes-editor/settings.json` or `.notes-editor/shares.json` tests.
2. Auto-record `window.location.origin` into `webUrl` when signed in on a deployed `https://` web origin, AND allow entering/changing `webUrl` right inside `ShareDialog` on Windows/Android.
3. Update Tauri's CSP `connect-src` in `src-tauri/tauri.conf.json` so Windows and Android apps can call `https://<webUrl>/api/share/*`.

*(Depends on Task 076's CORS headers on `/api/share/*` for live Worker calls.)*

## Read first
- `src/core/public-shares.ts` and `src/core/web-links.ts`.
- `src/ui/ShareDialog.tsx`, `src/ui/PageView.tsx`, `src/ui/Breadcrumb.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.
- `src-tauri/tauri.conf.json`.
- `tests/public-web-links.test.ts` and `tests/settings.test.ts` (do NOT modify `src/core/settings.ts`'s `defaultSettings()` shape).
- `AGENTS.md` (zero new dependencies; never edit `tests/`; no real URLs/tokens in code/tests/screenshots).

## Steps

### 1. Add optional synced `webUrl` to `src/core/public-shares.ts`
- Extend `PublicSharesData`:
  ```ts
  export interface PublicSharesData {
    version: 1;
    webUrl?: string;
    shares: Record<string, PublicShareRecord>;
  }
  ```
- Export `normalizeWebAppUrl(raw: string | null | undefined): string | null`:
  - Trims whitespace; returns `null` if empty.
  - Parses with `new URL(...)`; returns `null` on invalid URL.
  - Rejects URLs containing username/password (`url.username` or `url.password`).
  - Allows `https:` for any hostname; allows `http:` ONLY for `localhost` or `127.0.0.1` (prevents sending `editToken` over plaintext HTTP to remote hosts).
  - Strips any `#hash`, `?search`, and trailing `/` from `pathname`, returning `${url.origin}${cleanPath}` (for root URLs like `https://notes.example.workers.dev/`, returns `https://notes.example.workers.dev`).
- Export `setPublicSharesWebUrl(data: PublicSharesData, rawUrl: string | null): PublicSharesData`:
  - Normalizes `rawUrl` via `normalizeWebAppUrl`. If `null`, omits `webUrl`; otherwise sets `webUrl`.
- Update `parsePublicShares` and `serializePublicShares`:
  - Parse optional `webUrl` via `normalizeWebAppUrl` (omitting the key when absent/invalid so `emptyPublicShares()` remains `{ version: 1, shares: {} }`!).
  - Include `webUrl` in serialized JSON ONLY when present.
- Preserve `data.webUrl` in `setPublicShare`, `remapPublicSharesInside`, `forgetPublicSharesInside`, and `prunePublicSharesToTree` so renaming, deleting, or pruning pages never drops the saved `webUrl`!

### 2. Update `src/ui/ShareDialog.tsx` for Windows & Android `webUrl` setup
- Add optional props:
  - `showWebUrlConfig?: boolean` (true on Windows/Android; false/omitted on Web)
  - `webUrl?: string | null`
  - `onSaveWebUrl?: (nextUrl: string) => void`
- When `showWebUrlConfig` is true:
  - Render a compact **Web app URL** section at the top of `ShareDialog`:
    - When `webUrl` is not set (or user clicks **Change**): show a text input (`placeholder="https://notes-editor.example.workers.dev"`), **Save** button (validates with `normalizeWebAppUrl` and shows an inline error `"Enter a valid https:// web app URL."` if invalid), and **Cancel** button (when editing an existing URL), plus a brief note `"Set your deployed web app URL once. It syncs across your devices."`
    - When `webUrl` is set and not editing: show the URL text with a small **Change** button.
  - When `webUrl` is missing (`!webUrl`), disable **Copy link** and **Make public** (or display a subtle note asking to set the Web app URL above first) so the user never copies a broken URL.
- When `showWebUrlConfig` is false/omitted (Web): keep the existing clean two-section layout unchanged.

### 3. Wire Desktop & Android Share + Auto-Synced `webUrl` in `src/ui/App.tsx`
- Compute `effectiveWebUrl`:
  - On Web (`isWebRuntime()`): `typeof window !== "undefined" ? normalizeWebAppUrl(window.location.href) : null`
  - On Desktop/Android (`!isWebRuntime()`): `publicSharesData.webUrl ?? null`
- **Auto-save `webUrl` on Web:** When `isWebRuntime()` and `account?.mode === "google" || account?.mode === "github"`, once `publicShares` is loaded, if `!publicSharesRef.current.webUrl` and `window.location.origin.startsWith("https://")`, save `window.location.origin` via `setPublicSharesWebUrl` so Desktop/Android get it automatically on next sync!
- **Enable Share & Copy web link on Desktop/Android:**
  - `canShare = isWebRuntime() || account?.mode === "google" || account?.mode === "github"`
  - In `handleOpenShare`: allow when `canShare` (remove the `if (!isWebRuntime()) return;` block).
  - Pass `onOpenShare` and `isPublicShared` to `PageView` whenever `canShare && openPath !== null`.
  - Pass `onShare` to `RowMenu` whenever `canShare`.
  - Pass `onCopyWebLink` to `PageView` (for `Breadcrumb`) and `RowMenu` whenever `effectiveWebUrl !== null` (using `buildPersonalPageUrl(effectiveWebUrl, path)`).
  - Render `<ShareDialog />` whenever `canShare && shareDialogPath !== null`, passing `showWebUrlConfig={!isWebRuntime()}`, `webUrl={effectiveWebUrl}`, and `onSaveWebUrl`.
  - In `handleMakePublic`, `handleUpdatePublic`, `handleTurnOffPublic`: pass `baseUrl: isWebRuntime() ? undefined : (effectiveWebUrl ?? undefined)` to `createPublicShare` / `updatePublicShare` / `deletePublicShare`! (Guard against missing `effectiveWebUrl` on desktop/Android with a clear error.)
  - Also on narrow mobile (`PageView.tsx` or `RowMenu.tsx`), `Share…` is already in `RowMenu` (accessible via the `⋯` page header menu on Android!).

### 4. Allow HTTPS share API calls in `src-tauri/tauri.conf.json`
- Update `app.security.csp` `connect-src` from:
  `connect-src 'self' ipc: http://ipc.localhost https://api.github.com`
  to:
  `connect-src 'self' ipc: http://ipc.localhost https: http://localhost:* http://127.0.0.1:*`
  so Windows and Android Tauri WebViews can reach the user's deployed Cloudflare Worker `/api/share/*` (and Google Drive / GitHub APIs) over HTTPS.

### 5. Styling (`src/ui/App.css`)
- Add clean styles for the compact `.share-web-url` section inside `ShareDialog` (URL display row with **Change** button, edit input row with **Save** / **Cancel**).

## Screenshots
Save in `tasks/screenshots/077/`:
1. `01-desktop-share-setup-url.png` — `ShareDialog` with `showWebUrlConfig` showing the Web app URL prompt before a URL is configured.
2. `02-desktop-share-configured.png` — `ShareDialog` with a configured placeholder Web app URL (`https://notes-editor.example.workers.dev`) showing both Personal link and Public link ready on desktop.

## Tests
`tests/desktop-android-web-sharing.test.ts` covers:
- `normalizeWebAppUrl`: valid `https://` URLs (stripping trailing slashes, query, hash; preserving subpath), `http://localhost` / `http://127.0.0.1`, rejecting remote `http://`, `javascript:`, `file:`, credentials in URL, and garbage strings.
- `setPublicSharesWebUrl`, `parsePublicShares`, `serializePublicShares`: omitting `webUrl` when unset (backward compatible), round-tripping valid `webUrl`, preserving `webUrl` across `setPublicShare`, `remapPublicSharesInside`, `forgetPublicSharesInside`, and `prunePublicSharesToTree`.
- `ShareDialog.tsx`, `App.tsx`, and `src-tauri/tauri.conf.json` wiring checks (desktop/Android Share enabled without `isWebRuntime()` gate, `baseUrl` passed to share APIs, `connect-src` allows `https:`).

Run:
- `npx vitest run tests/desktop-android-web-sharing.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Deep-linking custom OS URI schemes (`notes-editor://...`) into the Windows/Android app.
- Any new npm or Cargo dependencies.

## Done when
- [x] `src/core/public-shares.ts` supports optional synced `webUrl` with `normalizeWebAppUrl` and `setPublicSharesWebUrl`, preserved across all share mutations.
- [x] `src/ui/ShareDialog.tsx` supports viewing/editing `webUrl` on Windows and Android.
- [x] `src/ui/App.tsx` auto-records `https://` web origin on Web, enables **Share** & **Copy web link** on Windows and Android, and passes `baseUrl` to public share API helpers.
- [x] `src-tauri/tauri.conf.json` CSP `connect-src` allows `https:` requests.
- [x] Screenshots saved in `tasks/screenshots/077/`.
- [x] `tests/desktop-android-web-sharing.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
