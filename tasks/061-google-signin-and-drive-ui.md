# Task 061: Google Sign-In native loopback + Welcome/Settings UI & App Drive sync wiring

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Wire **Feature 6 (Google Sign-In & Google Drive sync)** end-to-end into the app (completing Feature 6, zero new dependencies):
1. **Google workspace discovery & callback helpers (`src/core/google-workspace.ts`):** discover or create the `Notes Editor` Drive folder via `appDataFolder/workspace.json`, validate OAuth callbacks (`state` + `code`), and decode the user's email from the OAuth ID token.
2. **Native desktop OAuth loopback (`src-tauri/src/lib.rs`, `src/platform/index.ts`):** zero-crate `std::net::TcpListener` loopback server on `127.0.0.1:0` that opens the Google consent URL in the system browser, receives `/callback`, shows a clean "Signed in" HTML page, and returns the callback query string through `src/platform/index.ts`.
3. **Welcome, Connect Google & Settings UI + App sync wiring (`src/ui/WelcomeScreen.tsx`, `src/ui/ConnectGoogleScreen.tsx`, `src/ui/PageTree.tsx`, `src/ui/App.tsx`):**
   - Add **"Continue with Google"** on `WelcomeScreen` (offline-aware).
   - Add `ConnectGoogleScreen` (device name, one-click Sign in with Google when `VITE_GOOGLE_CLIENT_ID` is set, or optional Client ID / Client Secret fields for local testing — never hardcode credentials).
   - Wire `mode: "google"` in `App.tsx`: token refresh + `runDriveSync` + `createDriveHistorySource` (Page History) + Settings menu display/sign-out/reset sync data.

## Read first
- `src/core/google-auth.ts`, `src/core/google-drive.ts`, `src/core/gdrive-sync.ts`, `src/core/account.ts`.
- `src/ui/WelcomeScreen.tsx`, `src/ui/ConnectGitHubScreen.tsx`, `src/ui/PageTree.tsx`, `src/ui/App.tsx`.
- `src/platform/index.ts` and `src-tauri/src/lib.rs` (remember: UI never calls Tauri directly — all native calls go through `src/platform/`).

## Steps

### 1. Workspace discovery & OAuth callback helpers (`src/core/google-workspace.ts`)
Pure TypeScript with zero DOM/React imports. `tests/google-workspace-and-oauth.test.ts` relies on these exact exports:
```ts
import type { DriveFileMeta } from "./google-drive";

export const GOOGLE_WORKSPACE_APPDATA_FILE = "workspace.json";
export const DEFAULT_DRIVE_FOLDER_NAME = "Notes Editor";

export interface GoogleWorkspaceMeta {
  version: 1;
  rootFolderId: string;
  rootFolderName: string;
}

export interface WorkspaceDiscoveryClient {
  readAppDataJson<T>(name: string): Promise<{ id: string; data: T } | null>;
  writeAppDataJson(name: string, data: unknown): Promise<DriveFileMeta>;
  createFolder(name: string, parentId?: string): Promise<DriveFileMeta>;
}

export function parseGoogleWorkspace(raw: unknown): GoogleWorkspaceMeta | null;

export function discoverOrCreateWorkspace(
  client: WorkspaceDiscoveryClient,
  folderName?: string,
): Promise<{
  rootFolderId: string;
  rootFolderName: string;
  isExisting: boolean;
}>;

export type OAuthCallbackResult =
  | { ok: true; code: string }
  | { ok: false; message: string };

export function parseGoogleOAuthCallback(
  callbackUrl: string,
  expectedState: string,
): OAuthCallbackResult;

export function decodeIdTokenEmail(idToken: string | undefined): string | null;
```
Exact rules:
- `parseGoogleWorkspace`: validates `version === 1`, non-empty `rootFolderId` (no whitespace), non-empty `rootFolderName`; returns `null` otherwise.
- `discoverOrCreateWorkspace`: calls `client.readAppDataJson(GOOGLE_WORKSPACE_APPDATA_FILE)`. If valid via `parseGoogleWorkspace`, returns `{ rootFolderId, rootFolderName, isExisting: true }`. Otherwise calls `client.createFolder(folderName ?? DEFAULT_DRIVE_FOLDER_NAME)`, writes `{ version: 1, rootFolderId: folder.id, rootFolderName: folder.name }` via `client.writeAppDataJson(GOOGLE_WORKSPACE_APPDATA_FILE, ...)`, and returns `{ rootFolderId: folder.id, rootFolderName: folder.name, isExisting: false }`.
- `parseGoogleOAuthCallback(callbackUrl, expectedState)`: parses URL query parameters; if `error === "access_denied"` returns `{ ok: false, message: "Google sign-in was canceled." }`; if any other `error` returns `{ ok: false, message: "Google sign-in failed." }`; if `state !== expectedState` returns `{ ok: false, message: "Sign-in state mismatch. Please try again." }`; if `code` is empty returns `{ ok: false, message: "Google did not return an authorization code." }`; otherwise `{ ok: true, code }`.
- `decodeIdTokenEmail(idToken)`: splits JWT on `.` (requires 3 parts), base64url-decodes the middle payload segment, parses JSON, and returns trimmed `email` if it's a non-empty string containing `@`, else `null` (never throws).

### 2. Native desktop OAuth loopback (`src-tauri/src/lib.rs`, `src/platform/index.ts`)
- In `src-tauri/src/lib.rs`:
  - Add a Tauri command `google_oauth_start_loopback() -> Result<{ port: u16, redirectUri: String }, String>` or single command `google_oauth_loopback(auth_url_template: String, timeout_secs: Option<u64>) -> Result<{ callbackUrl: String, redirectUri: String }, String>` using `std::net::TcpListener::bind("127.0.0.1:0")` (zero new Rust crates!):
    - Replaces `__REDIRECT_URI__` in `auth_url_template` with the percent-encoded `http://127.0.0.1:<port>/callback`, validates the URL is `https://accounts.google.com/...`, opens it in the system browser, waits up to `timeout_secs.unwrap_or(180)` seconds for a single GET `/callback?...` request on a background thread (`tauri::async_runtime::spawn_blocking`), responds with a clean `200 OK` HTML confirmation page ("Signed in to Notes Editor — you can close this tab."), and returns `{ callbackUrl, redirectUri }`.
  - Register the command in `tauri::generate_handler![...]`.
  - Add a Rust unit test in `src-tauri/src/lib.rs` validating the URL template replacement and that non-`https://accounts.google.com/` URLs are rejected.
- In `src/platform/index.ts`:
  - Export `runGoogleOAuthLoopback(authUrlTemplate: string): Promise<{ callbackUrl: string; redirectUri: string }>` wrapping `invoke("google_oauth_loopback", ...)`.

### 3. WelcomeScreen, ConnectGoogleScreen & App Drive sync wiring (`src/ui/WelcomeScreen.tsx`, `src/ui/ConnectGoogleScreen.tsx`, `src/ui/PageTree.tsx`, `src/ui/App.tsx`, `src/ui/App.css`)
- **`WelcomeScreen.tsx`:**
  - Add `onChooseGoogle?: () => void` prop and render **"Continue with Google"** as the primary cloud option (greyed out with `"Needs an internet connection"` when offline), alongside **"Sync with GitHub"** and **"This device only"**.
- **`ConnectGoogleScreen.tsx`:**
  - Clean setup screen matching `ConnectGitHubScreen.tsx`:
    - Device name field (pre-filled with `defaultDeviceName`).
    - Reads optional `import.meta.env.VITE_GOOGLE_CLIENT_ID` (and `VITE_GOOGLE_CLIENT_SECRET`); if not embedded at build time, provides clean inputs for Google OAuth Client ID (and optional Client Secret) with a brief helper note pointing to the Google Cloud Desktop OAuth client setup.
    - Clicking **"Sign in with Google"** runs PKCE + `runGoogleOAuthLoopback` → `parseGoogleOAuthCallback` → `exchangeCodeForTokens` → `decodeIdTokenEmail` → `discoverOrCreateWorkspace` → saves refresh token securely via `saveToken(googleAccountKey(email), refreshToken)` (never in plain text!) → calls `onConnected(account, isExisting)`.
- **`App.tsx` & `PageTree.tsx`:**
  - Support `account.mode === "google"` in `runAppSync`:
    - Loads stored refresh token via `loadToken(googleAccountKey(account.email))` (if missing, returns `auth` error and pauses auto-sync).
    - Refreshes access token via `refreshAccessToken` (caching `{ accessToken, expiresAt }` in memory in a `useRef` — never persisted to disk!).
    - Runs `runDriveSync({ fs, store: driveSyncStoreRef.current, client: new GoogleDriveClient(accessToken), rootFolderId: account.rootFolderId, merge: mergeText, allowMassDelete })`.
    - Handles `mass-delete`, `auth` pause, conflicts, sync log, and tree/open-page reload identically to GitHub!
  - Wire `createDriveHistorySource` into `PageHistoryDialog` when `account.mode === "google"`.
  - In `PageTree.tsx` Settings menu:
    - When `account.mode === "google"`: show `Google Drive · {account.email}` (`{account.rootFolderName}`), **Reset sync data…**, and **Sign out** (clears keyring token via `clearToken(googleAccountKey(account.email))`).
    - When on `device` mode: show both **Connect Google Drive…** and **Connect GitHub…**.

## Screenshots
Save in `tasks/screenshots/061/` (using synthetic test state only — no real Google accounts or tokens):
1. Desktop: updated **WelcomeScreen** showing **This device only**, **Continue with Google**, and **Sync with GitHub**.
2. Desktop: **ConnectGoogleScreen** showing device name and Google sign-in form cleanly styled.
3. Desktop: **Settings** menu in the sidebar footer when connected to a synthetic Google account (`alice@example.com · Notes Editor`).

## Tests
- `tests/google-workspace-and-oauth.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Android Custom Tabs native plugin / real-device Google Play Services verification (follow-up when Android OAuth Client ID & SHA-1 are configured).
- Real Google Cloud credentials in git.
- Release builds.

## Done when
- [x] `src/core/google-workspace.ts` implemented and tested.
- [x] Desktop loopback OAuth command added in `src-tauri/src/lib.rs` (zero new crates) and wrapped in `src/platform/index.ts`.
- [x] `WelcomeScreen.tsx`, `ConnectGoogleScreen.tsx`, `PageTree.tsx`, and `App.tsx` wired for Google Sign-In, Drive sync, and Drive page history.
- [x] Screenshots saved in `tasks/screenshots/061/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
