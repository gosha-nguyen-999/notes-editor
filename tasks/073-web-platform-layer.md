# Task 073: Web platform layer (IndexedDB storage, browser tokens, Web GIS auth & runtime switching)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Promote the verified Web Stage 0 storage, token, and Google Identity Services (GIS) foundations into `src/platform/` and add clean Tauri-vs-Web runtime switching so `npm run build` / `npm run dev:vite` runs the full app natively in any modern browser with zero Tauri errors — while keeping Windows and Android Tauri behavior 100% unchanged.

## Read first
- `prototypes/web-stage0/web-proto.ts` and `prototypes/web-stage0/RESULTS.md` (verified Task 072 prototype).
- `src/platform/index.ts` and `src/platform/tauri-fs.ts` (the ONLY two files importing `@tauri-apps`).
- `src/ui/ConnectGoogleScreen.tsx` and `src/ui/App.tsx` (`getGoogleAccessToken` around line 1961, `getNotesRoot` around line 4633).
- `AGENTS.md` (zero new dependencies; never edit `tests/` or delete `prototypes/web-stage0/`).

## Steps

### 1. Create `src/platform/web-fs.ts`
Promote `prototypes/web-stage0/web-proto.ts`'s storage and token classes into production `src/platform/web-fs.ts` with atomic rename safety:
- Export:
  - `KvEntry`, `KvStore` (with optional `replaceBatch?(deletes: readonly string[], sets: readonly [string, KvEntry][]): Promise<void>`)
  - `MemoryKvStore`
  - `BrowserIdbKvStore` (supports opening `"notes-editor-web"` with both `"notes"` and `"device"` object stores in `onupgradeneeded`, and implements `replaceBatch` inside a **single atomic `readwrite` IndexedDB transaction** so a mid-rename crash can never lose files!)
  - `normalizeWebPath(path: string, allowEmpty?: boolean): string`
  - `WebFileSystem` (`implements FileSystem`, using `kv.replaceBatch` when available — or writing target keys before deleting source keys — plus `clearAll(): Promise<void>`)
  - `StorageLike`, `WebTokenStore` (namespaced `"notes-editor:token:"`, strict `accountKey` validation, `save`, `load`, `clear`, `clearAll`, never logging tokens).

### 2. Create `src/platform/web-auth.ts`
Pure-static browser Google Identity Services (GIS) auth module (zero backend, zero client secret):
- Export:
  - `GisTokenRequestConfig`, `GisParsedToken`, `StoredWebGoogleToken` (`{ accessToken: string; expiresAtMs: number }`)
  - `buildGisTokenRequest`, `parseGisTokenResponse`, `isGisTokenExpired`
  - `serializeWebGoogleToken(token: StoredWebGoogleToken): string` and `parseWebGoogleToken(raw: string | null): StoredWebGoogleToken | null`
  - `fetchGoogleUserEmail(accessToken: string, fetchImpl?: FetchLike): Promise<string>` — fetches `https://www.googleapis.com/oauth2/v3/userinfo` with `Authorization: Bearer <accessToken>` and returns the non-empty trimmed `email` string (throws `GoogleAuthError` on network/auth failure or missing email).
  - `requestBrowserGoogleAccessToken(params: { clientId: string; prompt?: "" | "consent" | "select_account" }): Promise<GisParsedToken>` — lazily loads `https://accounts.google.com/gsi/client`, runs `google.accounts.oauth2.initTokenClient`, and resolves with `GisParsedToken` (or rejects with `GoogleAuthError`).

### 3. Add Tauri-vs-Web runtime switching in `src/platform/index.ts`
- Export:
  - `isTauriRuntime(win?: unknown): boolean` — returns `true` iff `win` (defaulting to `typeof window !== "undefined" ? window : undefined`) is an object containing `"__TAURI_INTERNALS__"`.
  - `isWebRuntime(win?: unknown): boolean` — returns `!isTauriRuntime(win)`.
  - `clearWebNotesStorage(): Promise<void>` — clears the web `notes` IndexedDB store (no-op on Tauri).
  - `resetWebStorage(): Promise<void>` — clears web `notes` + `device` IndexedDB stores and all web tokens (no-op on Tauri).
- Lazily initialize `notesFileSystem()` and `deviceFileSystem()` based on `isTauriRuntime()`:
  - On Tauri: `TauriFileSystem("notes")` / `TauriFileSystem("device")` (unchanged).
  - On Web: `WebFileSystem(new BrowserIdbKvStore("notes-editor-web", "notes"))` / `WebFileSystem(new BrowserIdbKvStore("notes-editor-web", "device"))`.
- Route all other platform functions cleanly when `!isTauriRuntime()`:
  - `saveToken` / `loadToken` / `clearToken` → `WebTokenStore(window.localStorage)`.
  - `openExternal(href)` → checks `!isBlockedLink(href)` and calls `window.open(trimmed, "_blank", "noopener,noreferrer")`.
  - `openAttachment(repoPath)` → checks `!isBlockedAttachmentFile(repoPath)`, reads bytes via `notesFileSystem().readBytes(repoPath)`, creates a `Blob` (`mimeForFileName(repoPath)`) + object URL, opens in a new tab (falling back to `<a download>` if popup is blocked), and revokes the object URL cleanly.
  - `copyText` / `copyFormatted` / `readClipboardText` → use Web Clipboard API directly without invoking Tauri.
  - `getNotesRoot()` → returns `"Browser storage"` on web (non-null so `ChooseFolderScreen` never appears on web).
  - `getLegacyNotesRoot()`, `pickNotesFolder()`, `getDeviceHostname()` → return `null`.
  - `setNotesRoot()` → throws `"Local notes folders are not available in the web version."`.
  - Desktop/Android native listeners & commands (`onMainWindowHidden`, `onQuitRequested`, `confirmQuit`, `cancelQuit`, `registerCaptureShortcut`, `openCaptureWindow`, `hideCaptureWindow`, `openMainWindow`, `notifyInboxCaptured`, `onCaptureOpen`, `onInboxCaptured`, `getReminderPermission`, `requestReminderPermission`, `scheduleSyncReminder`, `cancelSyncReminder`, `openNotificationSettings`): safe no-ops / `"denied"` on web (zero `invoke` calls!).

### 4. Wire Web GIS sign-in & session check in `src/ui/ConnectGoogleScreen.tsx` & `src/ui/App.tsx`
- In `src/ui/ConnectGoogleScreen.tsx`:
  - When `isWebRuntime()`:
    - Read `VITE_GOOGLE_WEB_CLIENT_ID` (falling back to `VITE_GOOGLE_CLIENT_ID` or manual Web Client ID input) and hide the desktop Client Secret input (not used in GIS browser flow).
    - Use `requestBrowserGoogleAccessToken({ clientId, prompt: "select_account" })` + `fetchGoogleUserEmail(gisToken.accessToken)` + `discoverOrCreateWorkspace(new GoogleDriveClient(gisToken.accessToken))`.
    - Persist `serializeWebGoogleToken({ accessToken: gisToken.accessToken, expiresAtMs: gisToken.expiresAtMs })` via `saveToken(googleAccountKey(email), ...)`.
    - Call `onConnected(account, workspace.isExisting, { clientId })`.
- In `src/ui/App.tsx`:
  - In `getGoogleAccessToken(email)`:
    - When `isWebRuntime()`: read `loadToken(googleAccountKey(email))` → `parseWebGoogleToken(...)`. If valid and `!isGisTokenExpired(parsed.expiresAtMs)`, cache and return `parsed.accessToken`; otherwise throw `new GoogleAuthError("invalid-grant", "Google session expired. Sign in again to continue syncing.")`.
  - Also when `isWebRuntime()` and the app starts, make sure `notesRoot` resolves cleanly without showing any Windows folder chooser or tray/capture errors.

## Screenshots
None (platform & auth plumbing — Web Welcome screen, Demo mode, and Web screenshots come in Task 074).

## Tests
- `tests/web-platform.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Web Welcome screen layout (hiding "This device only", adding "Try demo" / "Reset demo" banner) and Cloudflare Pages deployment docs (Task 074).
- Deleting `prototypes/web-stage0/`.

## Done when
- [x] `src/platform/web-fs.ts` implements `WebFileSystem` (with atomic `replaceBatch` rename), `BrowserIdbKvStore`, `MemoryKvStore`, `normalizeWebPath`, and `WebTokenStore`.
- [x] `src/platform/web-auth.ts` implements GIS helpers, `serializeWebGoogleToken` / `parseWebGoogleToken`, `fetchGoogleUserEmail`, and `requestBrowserGoogleAccessToken`.
- [x] `src/platform/index.ts` exports `isTauriRuntime`, `isWebRuntime`, `clearWebNotesStorage`, `resetWebStorage` and routes all platform functions cleanly on web without calling Tauri `invoke`/`listen`.
- [x] `src/ui/ConnectGoogleScreen.tsx` and `src/ui/App.tsx` support Web GIS sign-in and expired-session handling cleanly.
- [x] `tests/web-platform.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
