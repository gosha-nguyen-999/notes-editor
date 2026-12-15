# Task 059: Google account model, OAuth PKCE & Drive v3 core client

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the core TypeScript & Rust token-key foundation for **Feature 6 (Google Sign-In & Google Drive sync)** cleanly in `src/core/` and `src-tauri/src/lib.rs` (zero new dependencies, zero UI changes yet — UI and sync runner come in Tasks 060–061):
1. **Google account mode (`src/core/account.ts`, `src-tauri/src/lib.rs`):**
   - Extend `Account` with `mode: "google"` (`email`, `rootFolderId`, `rootFolderName`, optional `deviceId`) and `googleAccountKey(email)` (`google:<email>`), keeping all existing `"device"` and `"github"` behavior 100% backwards-compatible.
   - Update `validate_account_key` in `src-tauri/src/lib.rs` to accept `google:<email>` keys alongside `github:<owner>/<repo>` so Google OAuth refresh tokens store securely in Windows Credential Manager & Android Keystore (never plain text).
2. **Production OAuth 2.0 + PKCE module (`src/core/google-auth.ts`):**
   - Pure TypeScript using Web Crypto + `fetch` (zero new dependencies): PKCE verifier/challenge, authorization URL builder, authorization-code exchange, refresh-token exchange, and structured `GoogleAuthError` (`offline`, `invalid-grant`, `invalid-client`, `rate-limited`, `other`).
3. **Production Google Drive REST API v3 client (`src/core/google-drive.ts`):**
   - Clean, typed Drive v3 client covering `appDataFolder` JSON read/write (`drive.appdata`), recursive workspace tree listing with duplicate-name detection, nested folder creation (`ensureFolderPath`), text & binary multipart upload, download, optimistic version-checked update (`updateFileChecked` → `DriveConflictError`), move/rename, trash, and per-file revision history (`listFileRevisions`, `downloadRevisionText`).

## Read first
- `prototypes/gdrive-stage0/gdrive-proto.ts` and `prototypes/gdrive-stage0/RESULTS.md` (already-verified PKCE & Drive v3 primitives).
- `src/core/account.ts` and `tests/account.test.ts` (keep all existing `"device"` and `"github"` tests 100% green!).
- `src-tauri/src/lib.rs` (`validate_account_key`, lines 965–975 & 1645–1655).

## Steps

### 1. Google account mode (`src/core/account.ts`, `src-tauri/src/lib.rs`)
- In `src/core/account.ts`:
  - Add a third branch to `Account`:
    ```ts
    | {
        version: 1;
        mode: "google";
        deviceName: string;
        deviceId?: string;
        email: string;
        rootFolderId: string;
        rootFolderName: string;
      }
    ```
  - Export `googleAccountKey(email: string): string` returning `` `google:${email.trim().toLowerCase()}` ``.
  - Update `parseAccount` and `serializeAccount` to handle `mode: "google"` cleanly:
    - Validate `email` (non-empty trimmed string containing `@`, no whitespace), `rootFolderId` (non-empty trimmed string, no whitespace), `rootFolderName` (non-empty trimmed string).
    - Preserve optional `deviceId` (matching `DEVICE_ID_RE`), omitting it when absent.
  - Keep all existing `mode: "device"` and `mode: "github"` parsing & serialization 100% unchanged!
- In `src-tauri/src/lib.rs`:
  - Update `validate_account_key` so it accepts both `github:<non-empty>` and `google:<non-empty>` (still rejecting empty strings, control chars/spaces, length > 200, or bare `"github:"` / `"google:"` with nothing after the colon).
  - Add a unit test assertion in `src-tauri/src/lib.rs` confirming `validate_account_key("google:alice@example.com")` returns `Ok(...)` and `validate_account_key("google:")` returns `Err(...)`.

### 2. Google OAuth 2.0 + PKCE (`src/core/google-auth.ts`)
Pure TypeScript with zero DOM/React imports. `tests/google-auth-and-drive.test.ts` relies on these exact exports:
```ts
export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
  "openid",
  "email",
] as const;

export type GoogleAuthErrorKind =
  | "offline"
  | "invalid-grant"
  | "invalid-client"
  | "rate-limited"
  | "other";

export class GoogleAuthError extends Error {
  readonly kind: GoogleAuthErrorKind;
  readonly status?: number;
  constructor(kind: GoogleAuthErrorKind, message: string, status?: number);
}

export interface GoogleTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
  scope?: string;
  idToken?: string;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export function base64UrlEncode(bytes: Uint8Array): string;
export function generateCodeVerifier(length?: number): string;
export function deriveCodeChallenge(verifier: string): Promise<string>;
export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes?: readonly string[];
}): string;
export function exchangeCodeForTokens(params: {
  clientId: string;
  clientSecret?: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokens>;
export function refreshAccessToken(params: {
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokens>;
```
Exact rules:
- Network/fetch rejection → throw `GoogleAuthError("offline", ...)`.
- HTTP 400/401 with `error === "invalid_grant"` → throw `GoogleAuthError("invalid-grant", ..., status)`.
- HTTP 400/401 with `error === "invalid_client"` or `"unauthorized_client"` → throw `GoogleAuthError("invalid-client", ..., status)`.
- HTTP 429 → throw `GoogleAuthError("rate-limited", ..., 429)`.
- Never include raw tokens or client secrets in thrown error messages!

### 3. Google Drive REST API v3 client (`src/core/google-drive.ts`)
Pure TypeScript with zero DOM/React imports. `tests/google-auth-and-drive.test.ts` relies on these exact exports:
```ts
export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  md5Checksum?: string;
  version?: string;
  modifiedTime?: string;
  size?: string;
  trashed?: boolean;
}

export interface DriveRevisionMeta {
  id: string;
  modifiedTime: string;
  size?: string;
  lastModifyingUser?: { displayName?: string; emailAddress?: string };
}

export interface WorkspaceTreeListing {
  /** Map of normalized repo-relative path (e.g. "Work/Plan.md", "Work/.assets/a.png") to DriveFileMeta. */
  files: Map<string, DriveFileMeta>;
  /** Map of normalized folder path (e.g. "Work", "Work/.assets") to Drive folder ID. */
  folders: Map<string, string>;
  /** Any paths where Drive contained multiple non-trashed items with the same name in the same parent. */
  duplicates: Map<string, DriveFileMeta[]>;
}

export class DriveConflictError extends Error {
  readonly fileId: string;
  readonly expectedVersion: string;
  readonly actualVersion: string;
  constructor(fileId: string, expectedVersion: string, actualVersion: string);
}

export class GoogleDriveClient {
  constructor(accessToken: string, fetchImpl?: FetchLike);
  listFiles(query: {
    spaces?: "drive" | "appDataFolder";
    q?: string;
  }): Promise<DriveFileMeta[]>;
  createFolder(name: string, parentId?: string): Promise<DriveFileMeta>;
  ensureFolderPath(
    rootFolderId: string,
    folderPath: string,
    knownFolders?: Map<string, string>,
  ): Promise<string>;
  uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
    appData?: boolean;
  }): Promise<DriveFileMeta>;
  downloadBytes(fileId: string): Promise<Uint8Array>;
  updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta>;
  moveOrRenameFile(opts: {
    fileId: string;
    newName?: string;
    addParentId?: string;
    removeParentId?: string;
  }): Promise<DriveFileMeta>;
  trashFile(fileId: string): Promise<void>;
  readAppDataJson<T>(name: string): Promise<{ id: string; data: T } | null>;
  writeAppDataJson(name: string, data: unknown): Promise<DriveFileMeta>;
  listWorkspaceTree(rootFolderId: string): Promise<WorkspaceTreeListing>;
  listFileRevisions(fileId: string): Promise<DriveRevisionMeta[]>;
  downloadRevisionText(fileId: string, revisionId: string): Promise<string>;
}
```
Exact rules:
- `listFiles` follows `nextPageToken` pagination automatically until all pages are collected.
- `listWorkspaceTree(rootFolderId)`: walks recursively starting from `rootFolderId`, skips trashed entries, records folders in `folders` and files in `files` keyed by `/` relative path. If two non-trashed siblings share the same `name`, records all of them in `duplicates` under that relative path and deterministically selects the most recently modified (`modifiedTime` descending, tie-break `id` ascending) as the canonical entry in `files`/`folders`.
- `ensureFolderPath(rootFolderId, folderPath, knownFolders)`: splits `folderPath` on `/` (empty returns `rootFolderId`), reuses IDs from `knownFolders` if present (otherwise queries or creates each segment in order and updates `knownFolders`).
- `writeAppDataJson(name, data)`: if a file named `name` already exists in `appDataFolder`, updates it in place via `PATCH /upload/drive/v3/files/{id}?uploadType=media`; otherwise creates it in `appDataFolder`.
- `updateFileChecked`: reads current metadata (`fields=id,name,mimeType,version,md5Checksum`); if `current.version !== expectedVersion`, throws `DriveConflictError`; otherwise uploads via `PATCH /upload/drive/v3/files/{fileId}?uploadType=media`.

## Screenshots
None (pure core + Rust validation task — UI comes in Task 061).

## Tests
- `tests/google-auth-and-drive.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`tests/account.test.ts`, etc.), TypeScript, and Cargo tests must still pass.

## Out of scope
- Google Drive sync runner & move journal (Task 060).
- Native OAuth loopback server & Welcome/Settings Google UI (Task 061).

## Done when
- [x] `Account` in `src/core/account.ts` supports `mode: "google"` + `googleAccountKey`, and `validate_account_key` in `src-tauri/src/lib.rs` accepts `google:` keys.
- [x] `src/core/google-auth.ts` and `src/core/google-drive.ts` implemented with zero new dependencies.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
