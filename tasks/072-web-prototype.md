# Task 072: Feature 8 throwaway prototype — Web storage, token store & browser auth gate

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Before wiring the real web version into `src/platform/`, run a small, isolated **throwaway prototype** under `prototypes/web-stage0/` (zero changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`) to prove the browser-side foundations from `docs/DECISIONS.md` section 2 (#7 Web version):
1. **Browser `FileSystem` over IndexedDB (`WebFileSystemProto` + `BrowserIdbKvStore`)**:
   - Proves every contract of `FileSystem` (`src/core/fs.ts`), including text + binary `Uint8Array` bytes (images/attachments), Vietnamese/emoji paths, nested folder renames, case-only renames, path-traversal rejection, `listAll`, `readManyText`, and `clearAll()` (for Demo reset & sign-out).
   - Verified end-to-end with the real `PageStore` (`src/core/pages.ts`)!
2. **Browser token storage (`WebTokenStoreProto`)**:
   - Namespaced `localStorage` / `StorageLike` store with strict `accountKey` validation, `save`, `load`, `clear`, and `clearAll` — never logs tokens.
3. **Pure-static Google Identity Services (GIS) popup auth helpers**:
   - Zero-backend browser OAuth token client helpers (`buildGisTokenRequest`, `parseGisTokenResponse`, `isGisTokenExpired`) for Google Drive (`drive.appdata`, `drive.file`, `openid`, `email`), computing expiry with a safety skew buffer and surfacing popup/denied errors cleanly.
4. **Live browser gate harness (`prototypes/web-stage0/index.html`) + Feasibility report (`prototypes/web-stage0/RESULTS.md`)**:
   - Standalone browser page to verify real IndexedDB reload persistence, `localStorage` tokens, direct browser GitHub CORS fetch, and optional runtime GIS popup sign-in (never hardcoding any client ID or token).
   - Short report documenting Cloudflare Pages deployment, Google Cloud Web OAuth Client setup (Authorized JavaScript origins), browser limits, and the exact plan for Tasks 073–074.

## Read first
- `docs/DECISIONS.md` section 2 (#7 Web version) & section 3 (Platform-layer rule, Web limits).
- `src/core/fs.ts` and `src/core/memory-fs.ts` (`FileSystem` exact semantics).
- `src/core/google-auth.ts` (`GOOGLE_DRIVE_SCOPES`).
- `tasks/058-gdrive-prototype.md` (reference prototype structure).
- `AGENTS.md` (zero new dependencies; never edit `src/` or `src-tauri/` in this prototype task; never commit real tokens or OAuth client IDs).

## Steps

### 1. Create `prototypes/web-stage0/web-proto.ts`
Pure TypeScript using only standard browser/Web APIs (zero external dependencies). `tests/web-proto.test.ts` relies on these exact exports:

```ts
export interface KvEntry {
  kind: "file" | "dir";
  bytes?: Uint8Array;
}

export interface KvStore {
  get(key: string): Promise<KvEntry | null>;
  set(key: string, entry: KvEntry): Promise<void>;
  delete(key: string): Promise<void>;
  entries(): Promise<[string, KvEntry][]>;
  clear(): Promise<void>;
}

export class MemoryKvStore implements KvStore { ... }

/** Browser IndexedDB-backed KvStore (zero dependencies, uses native `indexedDB`). */
export class BrowserIdbKvStore implements KvStore {
  constructor(dbName?: string, storeName?: string);
  ...
}

/** Validates and normalizes a relative notes path; rejects leading/trailing `/`, `..`, `.`, `\\`, and NUL/control chars. */
export function normalizeWebPath(path: string, allowEmpty?: boolean): string;

export class WebFileSystemProto implements FileSystem {
  constructor(kv: KvStore);
  list(dir: string): Promise<DirEntry[]>;
  exists(path: string): Promise<EntryKind | null>;
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  listAll(): Promise<Record<string, DirEntry[]>>;
  readManyText(paths: string[]): Promise<Record<string, string>>;
  clearAll(): Promise<void>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export class WebTokenStoreProto {
  constructor(storage: StorageLike, prefix?: string);
  save(accountKey: string, token: string): void;
  load(accountKey: string): string | null;
  clear(accountKey: string): void;
  clearAll(): void;
}

export interface GisTokenRequestConfig {
  client_id: string;
  scope: string;
  prompt: "" | "consent" | "select_account";
}

export interface GisParsedToken {
  accessToken: string;
  expiresAtMs: number;
  scope: string;
  tokenType: string;
}

export function buildGisTokenRequest(params: {
  clientId: string;
  scopes?: readonly string[];
  prompt?: "" | "consent" | "select_account";
}): GisTokenRequestConfig;

export function parseGisTokenResponse(
  raw: Record<string, unknown>,
  nowMs?: number,
): GisParsedToken;

export function isGisTokenExpired(
  expiresAtMs: number,
  nowMs?: number,
  skewMs?: number,
): boolean;
```

Exact behavioral rules:
- `normalizeWebPath(path, allowEmpty = false)`:
  - When `path === ""`: returns `""` if `allowEmpty`, else throws.
  - Rejects any path containing `\`, `\0`, leading `/`, trailing `/`, empty segment `//`, or segment `.` or `..`.
- `WebFileSystemProto`:
  - Matches `MemoryFileSystem` & Rust `notes_fs` semantics:
    - `exists("")` is `"dir"`.
    - `writeText` / `writeBytes` create parent dirs implicitly (or explicitly), overwrite existing files, throw if target is an existing dir, and store UTF-8 / raw `Uint8Array` copies (mutating caller's buffer later must not corrupt stored bytes).
    - `readText` / `readBytes` throw if missing or a directory.
    - `list(dir)` returns direct children only (`[]` for missing folder).
    - `rename(from, to)` moves a file or entire folder subtree (creating target parent dirs), allows case-only rename when no other conflicting path exists, refuses missing `from`, refuses overwriting existing `to`, and refuses moving a folder into itself/descendant.
    - `remove(path)` removes a file (leaving its parent folder intact as an empty dir) or an empty folder; throws for missing paths or non-empty folders.
    - `listAll()` returns `""` and all non-hidden subfolders (matching Rust `list_all`).
    - `readManyText(paths)` returns UTF-8 contents for existing files and omits missing ones.
    - `clearAll()` wipes the backing `KvStore`.
- `WebTokenStoreProto`:
  - Validates `accountKey` against `/^[a-z0-9][a-z0-9._-]{0,63}$/i` (throws on invalid key).
  - Namespaces keys with `prefix` (default `"notes-editor:token:"`).
  - `clearAll()` removes only keys starting with `prefix` (leaves unrelated `localStorage` keys untouched).
- GIS helpers:
  - `buildGisTokenRequest`: validates non-empty trimmed `clientId`, defaults `scopes` to `GOOGLE_DRIVE_SCOPES`, defaults `prompt` to `"select_account"`.
  - `parseGisTokenResponse`: throws descriptive `Error` when `raw.error` is present (e.g. `access_denied`, `popup_closed`) or `access_token` is missing/empty; computes `expiresAtMs = nowMs + expiresIn * 1000` (defaulting `expiresIn` to `3600` if omitted/invalid, `tokenType` to `"Bearer"`).
  - `isGisTokenExpired(expiresAtMs, nowMs = Date.now(), skewMs = 60_000)`: returns `nowMs + skewMs >= expiresAtMs`.

### 2. Create standalone browser gate page (`prototypes/web-stage0/index.html`)
- Small, zero-dependency HTML + inline module page runnable via `npm run dev:vite` at `/prototypes/web-stage0/index.html`:
  - Button to run automated **Browser Storage & Token Gate** (tests real `BrowserIdbKvStore` + `WebFileSystemProto` + `WebTokenStoreProto` + reload persistence key).
  - Optional input to test live **GitHub CORS** (`GET https://api.github.com/repos/owner/repo` — public repo or user-supplied token at runtime, never saved).
  - Optional input to test live **Google GIS Popup** (loads `https://accounts.google.com/gsi/client` on demand when user enters a Web Client ID at runtime).

### 3. Write feasibility & deployment report (`prototypes/web-stage0/RESULTS.md`)
Document:
- Platform-layer audit confirming only `src/platform/index.ts` and `src/platform/tauri-fs.ts` import `@tauri-apps`.
- Live browser check results (IndexedDB text/binary/reload persistence, `localStorage` tokens, GitHub REST API CORS).
- Cloudflare Pages deployment steps (`npm run build` → `dist/`, free unlimited static tier, custom domain/HTTPS) and Google Cloud Web OAuth Client setup (Authorized JavaScript origins, ~1 hr GIS access token & 1-click reconnect UX).
- Clear checklist for **Task 073** (Web platform layer in `src/platform/`) and **Task 074** (Web Welcome screen with Google Drive / GitHub / Try demo — no local-only mode — + Reset demo & README/deploy guide).

## Screenshots
None (throwaway prototype under `prototypes/web-stage0/` — no changes to the main app UI).

## Tests
- `tests/web-proto.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass with zero changes to `src/` or `src-tauri/`.

## Out of scope
- Any changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`.
- Committing any real OAuth client IDs, secrets, or tokens.

## Done when
- [x] `prototypes/web-stage0/web-proto.ts` implements `MemoryKvStore`, `BrowserIdbKvStore`, `normalizeWebPath`, `WebFileSystemProto`, `WebTokenStoreProto`, and GIS auth helpers with zero new dependencies.
- [x] `prototypes/web-stage0/index.html` and `prototypes/web-stage0/RESULTS.md` are created and verified.
- [x] `tests/web-proto.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass with zero changes to `src/` or `src-tauri/`.
- [x] Pull request opened with the description from `AGENTS.md`.
