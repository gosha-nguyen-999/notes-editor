# Task 058: Feature 6 throwaway prototype — Google Sign-In & Google Drive sync gate

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Before designing or building real Google Drive sync into the app, run a small, isolated **throwaway prototype** under `prototypes/gdrive-stage0/` (zero changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`) to prove the risky unknowns from `docs/DECISIONS.md` section 2 (#6):
1. **Desktop OAuth 2.0 + PKCE loopback flow** (built-in Web Crypto `SHA-256` + `fetch`, zero new dependencies): auth URL, code exchange, and refresh token flow.
2. **Google Drive REST API v3 primitives** (`drive.appdata` + `drive.file` scopes):
   - Hidden `appDataFolder` JSON read/write (device list & workspace metadata).
   - Visible folder creation, text (`.md`) & binary (`.png`) multipart upload, download, update with **optimistic version/checksum check** (handling Drive's lack of atomic compare-and-swap), **duplicate-name detection**, parent move, and trash/delete.
3. **Live gate script & Android feasibility report:**
   - Standalone runnable script (`prototypes/gdrive-stage0/run-proto.mjs`) the user can run locally with their Google Cloud OAuth Desktop Client ID to test live sign-in + Drive round-trip + cross-device `drive.file` visibility.
   - Short report (`prototypes/gdrive-stage0/RESULTS.md`) documenting the Google Cloud Console setup steps (Desktop + Android OAuth clients, consent screen, leaving Testing mode), Drive API limits observed, and the recommended Android sign-in path for Tauri 2 (comparing `tauri-plugin-google-auth` vs Custom Tabs PKCE).

## Read first
- `docs/DECISIONS.md` section 2 (#6 Google sign-in and Google Drive).
- `src/core/sync-run.ts` (`Remote` interface — so the prototype client's operations align with what our provider-agnostic sync engine will later need).
- `AGENTS.md` (zero new dependencies, never commit real tokens or OAuth client secrets).

## Steps

### 1. Pure PKCE & Drive v3 prototype module (`prototypes/gdrive-stage0/gdrive-proto.ts`)
Pure TypeScript using only standard Web APIs (`crypto.subtle`, `fetch`, `TextEncoder`, `TextDecoder`, `URLSearchParams`) — zero external dependencies. `tests/gdrive-proto.test.ts` relies on these exact exports:
```ts
export const DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
  scope?: string;
}

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  md5Checksum?: string;
  version?: string;
  modifiedTime?: string;
  trashed?: boolean;
}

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

export function buildMultipartRelatedBody(
  metadata: Record<string, unknown>,
  content: Uint8Array,
  contentType: string,
  boundary?: string,
): { body: Uint8Array; contentType: string };

export function findDuplicateNames(
  files: readonly DriveFileMeta[],
): Map<string, DriveFileMeta[]>;

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export class DriveProtoClient {
  constructor(accessToken: string, fetchImpl?: FetchLike);
  listFiles(query: {
    spaces?: "drive" | "appDataFolder";
    q?: string;
  }): Promise<DriveFileMeta[]>;
  createFolder(name: string, parentId?: string): Promise<DriveFileMeta>;
  uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
    appData?: boolean;
  }): Promise<DriveFileMeta>;
  downloadBytes(fileId: string): Promise<Uint8Array>;
  /** Updates file content only if remote `version` still matches `expectedVersion` (throws ConflictError if changed). */
  updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta>;
  moveFile(
    fileId: string,
    addParentId: string,
    removeParentId: string,
  ): Promise<DriveFileMeta>;
  trashFile(fileId: string): Promise<void>;
}

export class DriveConflictError extends Error {
  readonly fileId: string;
  readonly expectedVersion: string;
  readonly actualVersion: string;
  constructor(fileId: string, expectedVersion: string, actualVersion: string);
}
```
Exact rules:
- `base64UrlEncode`: standard RFC 4648 base64url (no `=`, `+` → `-`, `/` → `_`).
- `generateCodeVerifier(length = 64)`: cryptographically random PKCE verifier (length clamped `43..128`, characters from `[A-Za-z0-9\-._~]`).
- `deriveCodeChallenge(verifier)`: `base64UrlEncode(SHA-256(utf8(verifier)))`.
- `buildGoogleAuthUrl`: builds `https://accounts.google.com/o/oauth2/v2/auth` with `response_type=code`, `code_challenge_method=S256`, `access_type=offline`, `prompt=consent`, and space-joined `scopes` (defaulting to `DRIVE_SCOPES`).
- `buildMultipartRelatedBody`: builds a valid RFC 2387 `multipart/related; boundary=...` payload containing the JSON metadata part (`application/json; charset=UTF-8`) and raw binary content part (`contentType`), with exact `\r\n` boundaries so both UTF-8 text and arbitrary binary PNG bytes survive intact.
- `findDuplicateNames`: groups non-trashed files by exact `name` (case-sensitive, or within the same parent) and returns only entries with `count > 1`.
- `DriveProtoClient.updateFileChecked`: fetches current file metadata (`fields=id,name,mimeType,version,md5Checksum`), throws `DriveConflictError` if `current.version !== expectedVersion`, otherwise uploads the new content via `PATCH /upload/drive/v3/files/{fileId}?uploadType=media&fields=...`.

### 2. Runnable live-gate CLI script (`prototypes/gdrive-stage0/run-proto.mjs`)
- Small zero-dependency Node script using `http.createServer` on `127.0.0.1:0` (ephemeral loopback port) + PKCE + `DriveProtoClient` logic:
  - Reads `GOOGLE_CLIENT_ID` (and optional `GOOGLE_CLIENT_SECRET` for Desktop OAuth clients) from environment variables — **never hardcodes any credentials**.
  - Opens/prints the Google sign-in URL, receives the loopback callback, exchanges the code for tokens, and runs a 6-step live check:
    1. Write & read `proto-marker.json` in `appDataFolder` (`drive.appdata`).
    2. Create a test folder `NotesEditor-Proto-Test` (`drive.file`).
    3. Upload a `.md` note and a tiny `.png` image (multipart upload) & verify downloaded bytes match.
    4. Run `updateFileChecked` with matching version (PASS) and stale version (confirms `DriveConflictError`).
    5. Test moving a file between two subfolders.
    6. Clean up (trash) the test folder & `appDataFolder` marker.

### 3. Feasibility & setup report (`prototypes/gdrive-stage0/RESULTS.md`)
- Document:
  - Step-by-step Google Cloud Console setup for the user (Desktop OAuth client, Android OAuth client + SHA-1 fingerprint, OAuth consent screen scopes `drive.appdata` & `drive.file`, why leaving Testing mode matters for the 7-day refresh-token expiry, privacy policy URL requirement).
  - How Drive v3 maps onto our existing provider-agnostic sync engine (`src/core/sync-run.ts`): move journal (no atomic multi-file commits), optimistic version checks, duplicate-name resolution, and per-file revision history.
  - Recommended Android Tauri 2 sign-in approach (evaluating `tauri-plugin-google-auth` vs Custom Tabs OAuth PKCE, plus what must be verified on a real Android phone for `drive.file` cross-device visibility).

## Screenshots
None (CLI/headless throwaway prototype — no changes to the main app UI).

## Tests
- `tests/gdrive-proto.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Any changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`.
- Committing any real OAuth client IDs, secrets, or tokens.

## Done when
- [x] `prototypes/gdrive-stage0/gdrive-proto.ts` implements PKCE, multipart upload, duplicate-name detection, and `DriveProtoClient` with optimistic version conflict checking.
- [x] `prototypes/gdrive-stage0/run-proto.mjs` provides a clean zero-dependency live-gate runner reading credentials only from env vars.
- [x] `prototypes/gdrive-stage0/RESULTS.md` documents Google Cloud setup, Drive-to-sync-engine mapping, and Android sign-in feasibility.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass with zero changes to `src/` or `src-tauri/`.
- [x] Pull request opened with the description from `AGENTS.md`.
