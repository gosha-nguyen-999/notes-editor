# Task 044: Binary files, page asset storage & binary GitHub sync

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the core storage, Rust native I/O, and GitHub sync foundation for V2 feature 4 (images and attachments): binary `FileSystem` reads/writes, per-page `<Page>/.assets/` storage with a 10 MB size limit, automatic asset moves/link rewrites on rename/duplicate/trash-restore, and binary-safe GitHub sync. Editor paste/drop/insert and inline image preview come in task 045; non-image attachment UI comes in task 046. Task 043 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", feature 4 ("Images and attachments: images first…, other attachments after. Needs a size limit, since GitHub rejects files over 100 MB.").
- `src/core/fs.ts`, `src/core/memory-fs.ts`, `src/platform/tauri-fs.ts`, `src-tauri/src/notes_fs.rs`, `src-tauri/src/lib.rs`.
- `src/core/pages.ts`, `src/core/trash.ts`, `src/core/page-links.ts` (code-fence/backtick skipping).
- `src/core/sync-plan.ts`, `src/core/sync-run.ts`, `src/core/sync-store.ts`, `src/core/github-remote.ts`.

## Storage rules
- Each page's images and attachments live directly inside `<Page>/.assets/<file>` (e.g. `Work/Week 2/.assets/screenshot.png`), linked from `Work/Week 2.md` with a relative, URI-encoded path (`![alt](Week%202/.assets/screenshot.png)`).
- Maximum file size: **10 MiB** (`10 * 1024 * 1024` bytes).
- Unrelated non-`.md` files outside `.assets/` (like `image.png`, `Work/pic.png`, `Work/notes.txt`) remain ignored by the page tree, duplicate, and sync — all v1 tests must keep passing untouched.

## Core logic

### 1. Binary file I/O (`FileSystem`, `MemoryFileSystem`, Rust `NotesFs`, `TauriFileSystem`)
- **`src/core/fs.ts`:** add optional binary methods to `FileSystem`:
  ```ts
  readBytes?(path: string): Promise<Uint8Array>;
  writeBytes?(path: string, bytes: Uint8Array): Promise<void>;
  ```
- **`src/core/memory-fs.ts`:** implement `readBytes` and `writeBytes` on `MemoryFileSystem` so arbitrary binary bytes (including `0x00`, `0xFF`, invalid UTF-8 sequences like PNG headers) round-trip intact, survive `rename`, and return defensive copies. Keep `readText`, `writeText`, and `snapshot()` backwards-compatible with all existing tests.
- **`src-tauri/src/notes_fs.rs`:** add:
  ```rust
  pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>, String>;
  pub fn write_bytes(&self, path: &str, bytes: &[u8]) -> Result<(), String>;
  ```
  `write_bytes` uses the same path validation (`resolve`), directory-overwrite check, parent creation, atomic temp-file write + `sync_all()` + `rename` as `write_text` (and `write_text` can delegate to `write_bytes`).
- **`src-tauri/src/lib.rs` and `src/platform/tauri-fs.ts`:**
  - Add Tauri commands `fs_read_bytes` (returning `Result<tauri::ipc::Response, String>` for zero-copy binary IPC) and `fs_write_bytes` (accepting base64 `data_base64: String` and decoding with a small built-in helper — **no new Rust crate**), and register both in `tauri::generate_handler!`.
  - Implement `readBytes` and `writeBytes` on `TauriFileSystem` using those commands.

### 2. Asset helpers (`src/core/attachments.ts`)
Pure TypeScript in `src/core/attachments.ts` (no DOM, no `@codemirror`, runs in Node tests). The tests rely on these exact names:
```ts
import type { FileSystem } from "./fs";

export const ASSETS_DIR = ".assets";
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

export const IMAGE_EXTENSIONS: ReadonlySet<string>; // .png, .jpg, .jpeg, .gif, .webp, .bmp, .avif

export type AttachmentErrorCode =
  | "too-large"
  | "empty"
  | "unsupported-type"
  | "invalid-name";

export class AttachmentError extends Error {
  readonly code: AttachmentErrorCode;
  readonly maxBytes?: number;
  constructor(code: AttachmentErrorCode, message: string, maxBytes?: number);
}

export interface SavePageAssetOptions {
  fs: FileSystem;
  pagePath: string;
  bytes: Uint8Array;
  fileName?: string;
  mimeType?: string;
  imagesOnly?: boolean;
  now?: () => Date;
}

export interface SavedPageAsset {
  fileName: string;
  repoPath: string;
  markdownTarget: string;
}

export function isImageFileName(name: string): boolean;
export function imageExtensionForMime(mime: string): string | null;
export function mimeForFileName(name: string): string;
export function pageAssetsDir(pagePath: string): string;
export function isPageAssetPath(repoPath: string): boolean;
export function cleanAssetFileName(name: string, fallbackStem?: string): string;
export function uniqueAssetName(desired: string, existing: string[]): string;
export function formatAssetLinkTarget(pagePath: string, fileName: string): string;
export function formatImageMarkdown(pagePath: string, fileName: string, alt?: string): string;
export function resolveAssetLink(pagePath: string, rawTarget: string): string | null;
export function rewritePageAssetLinks(text: string, oldPageName: string, newPageName: string): string;
export function savePageAsset(opts: SavePageAssetOptions): Promise<SavedPageAsset>;
```

Exact rules (see `tests/attachments.test.ts`):
- **`isImageFileName`:** checks the lowercase extension against `IMAGE_EXTENSIONS` (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.avif`). Rejects `.svg`, `.pdf`, `.txt`, and extensionless names.
- **`imageExtensionForMime`:** normalises `mime` (strips `;...` parameters, trims, lowercases) and maps `image/png` → `".png"`, `image/jpeg` / `image/jpg` → `".jpg"`, `image/gif` → `".gif"`, `image/webp` → `".webp"`, `image/bmp` → `".bmp"`, `image/avif` → `".avif"`; returns `null` for anything else (including `image/svg+xml`).
- **`mimeForFileName`:** maps supported image extensions to their MIME type (`.jpg`/`.jpeg` → `"image/jpeg"`, etc.), falling back to `"application/octet-stream"`.
- **`pageAssetsDir(pagePath)`:** `${pagePath}/.assets` (throws `AttachmentError("invalid-name", ...)` if `pagePath` is empty).
- **`isPageAssetPath(repoPath)`:** true only when `repoPath` is a safe relative path with at least 3 segments (`<page...>/<page>/.assets/<file>`), the second-to-last segment is `".assets"`, none of the preceding segments or the filename starts with `"."`. False for root `".assets/foo.png"`, nested `"Work/.assets/sub/a.png"`, dotfiles `"Work/.assets/.keep"`, and paths under `.trash/` or `.notes-editor/`.
- **`cleanAssetFileName(name, fallbackStem = "image")`:** NFC-normalises, splits into stem + extension (last `.` when both sides are non-empty; lowercases the extension), replaces forbidden chars (`\ / : * ? " < > |` and control chars `\x00-\x1f`) with `-`, collapses whitespace, trims spaces and leading/trailing dots from stem; if stem is empty or a Windows reserved name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`), uses `fallbackStem`; trims stem to stay within 255 UTF-8 bytes including the extension.
- **`uniqueAssetName(desired, existing)`:** compares NFC + lowercase against `existing`; if taken, appends ` (2)`, ` (3)`, … before the extension until free.
- **`formatAssetLinkTarget(pagePath, fileName)`:** `${encodeSegment(pageName)}/.assets/${encodeSegment(fileName)}` where `pageName` is the last segment of `pagePath` (NFC) and `encodeSegment` applies `encodeURIComponent` plus encoding `(` → `%28` and `)` → `%29` so parentheses in page or file names (e.g. `Week 3 (2)`) never break markdown link destinations.
- **`formatImageMarkdown(pagePath, fileName, alt = "")`:** `![${cleanAlt}](${formatAssetLinkTarget(pagePath, fileName)})` where `cleanAlt` replaces `\r`, `\n`, `[`, `]` with spaces, collapses consecutive whitespace to a single space, and trims.
- **`resolveAssetLink(pagePath, rawTarget)`:** parses a relative link target (supporting optional `<...>` angle brackets and optional leading `./`, ignoring external schemes like `https://`, `data:`, `javascript:`, `file:`, and rejecting `..`, `\\`, `\0`, or bare `.assets/...` targets without a page segment). Decodes percent-encoded segments (NFC), requires at least 3 segments ending in `/.assets/<file>`, resolves against the parent directory of `pagePath`, and returns the repo-relative path only if `isPageAssetPath(resolved)` is true; otherwise `null`.
- **`rewritePageAssetLinks(text, oldPageName, newPageName)`:** rewrites markdown links and image embeds (`![...](...)` and `[...](...)`) whose destination points to `<oldPageName>/.assets/<file>` (matched NFC + case-insensitively after URI-decoding; handles optional leading `./`, `<...>` destinations, balanced parentheses, and optional titles like `"caption"`), updating only the first path segment to `newPageName` (URI-encoded with `(` / `)` as `%28` / `%29` unless inside `<...>`). Skips fenced code blocks (` ``` ` / `~~~`) and inline backtick spans; leaves everything else byte-for-byte untouched.
- **`savePageAsset(opts)`:**
  - Rejects empty `pagePath` (`invalid-name`), `bytes.byteLength === 0` (`empty`), and `bytes.byteLength > MAX_ATTACHMENT_BYTES` (`too-large`, with `maxBytes: MAX_ATTACHMENT_BYTES`).
  - When `fileName` is omitted or blank: generates `image-YYYYMMDD-HHmmss<ext>` in **UTC** from `opts.now?.() ?? new Date()`, using `imageExtensionForMime(mimeType ?? "")`.
  - When `imagesOnly` is true: requires a supported image extension (from `fileName`, or appended from `imageExtensionForMime(mimeType ?? "")` when `fileName` has no image extension); otherwise throws `AttachmentError("unsupported-type", ...)`.
  - Cleans the filename with `cleanAssetFileName`, deduplicates against existing files in `pageAssetsDir(pagePath)` with `uniqueAssetName`, writes with `fs.writeBytes(repoPath, bytes)`, and returns `{ fileName, repoPath, markdownTarget }`.

### 3. Page operations (`src/core/pages.ts`, `src/core/trash.ts`)
- **`PageStore.rename(path, newTitle)`:** after renaming `path.md` and `path/` (which moves `.assets/` automatically), if `mdPath(newPath)` exists, read it and apply `rewritePageAssetLinks(text, currentName, cleanedName)` (writing back only if changed), in addition to `rewriteLinksAcrossAllPages`.
- **`PageStore.duplicate(path, options)`:**
  - When copying a page (root copy, and each child page when `includeSubPages` is `true`), also copy every non-dot file directly inside `<src>/.assets/` to `<dest>/.assets/` using binary reads/writes (`readBytes`/`writeBytes` when available).
  - Apply `rewritePageAssetLinks(text, name, destName)` to the root copy's markdown text so its image links point to `<destName>/.assets/...`.
  - Keep skipping unrelated non-`.md` files outside `.assets/` (so all existing `tests/duplicate.test.ts` cases still pass).
- **`PageStore.deletePage(path)`:** inside `deleteMarkdownSubtree`, also remove `.assets/` folders (and their files) of deleted pages so app-managed assets are cleaned up while leaving unrelated non-`.md` files untouched.
- **`Trash.restore(id)`:** if a clash forced renaming the restored page (`candidate !== item.title`), rewrite relative asset links inside `mdPath(destPath)` using `rewritePageAssetLinks(text, item.title, candidate)`.

### 4. Binary-safe GitHub sync (`src/core/sync-plan.ts`, `src/core/github-remote.ts`, `src/core/sync-run.ts`)
- **`src/core/sync-plan.ts`:**
  - Export `gitBlobShaBytes(bytes: Uint8Array): Promise<string>` (`SHA-1("blob <byteLength>\0" + bytes)`). `gitBlobSha(text)` can delegate to it.
  - Export `isBinarySyncedPath(path: string): boolean`: true for `isPageAssetPath(path)` and for non-`.md`/non-`.json` files under `.trash/<id>/...`.
  - Update `isSyncedPath(path)` to return `true` for `isPageAssetPath(path)` as well as existing `.md`, `.trash/<id>/...`, and `.notes-editor/*.json` paths.
  - Update `isPagePath(path)` so it returns `false` for `isPageAssetPath(path)` (assets are not counted as pages in `commitMessage` or the mass-delete guard).
  - Update `scanLocal(fs)`: descend into `<page>/.assets` folders (1 level deep, skipping nested dirs/dotfiles); hash binary synced files using `fs.readBytes` + `gitBlobShaBytes` (falling back to UTF-8 encoding of `readText` if `readBytes` is not implemented).
- **`src/core/github-remote.ts`:**
  - Export `encodeBase64Bytes(bytes: Uint8Array): string` and `decodeBase64Bytes(base64: string): Uint8Array` (and let `encodeBase64Utf8` / `decodeBase64Utf8` reuse them).
  - Implement on `GitHubRemote`:
    - `getBlobBytes(sha: string): Promise<Uint8Array>`
    - `createBlobBytes(bytes: Uint8Array): Promise<string>` (sends `{ content: encodeBase64Bytes(bytes), encoding: "base64" }`)
    - `createFirstFileBytes(path: string, bytes: Uint8Array, message: string): Promise<void>`
- **`src/core/sync-run.ts`:**
  - Add optional `getBlobBytes?`, `createBlobBytes?`, and `createFirstFileBytes?` to `Remote` (keeping all existing `FakeRemote` mocks compatible).
  - For paths where `isBinarySyncedPath(path)` is true:
    - Upload (`upload`, `keep-local`): read bytes via `fs.readBytes`; if `bytes.byteLength > MAX_ATTACHMENT_BYTES`, do not upload — add `path` to `skipped` and leave `nextFiles[path]` unchanged. Otherwise upload with `remote.createBlobBytes(bytes)`.
    - Download (`download`, `keep-remote`): fetch via `remote.getBlobBytes(remoteSha)`, re-hash local bytes before writing, and write via `fs.writeBytes`.
    - Delete local (`delete-local`): re-hash local bytes before removing, and prune empty `.assets/` and parent folders.
    - Conflict (`merge` or `add-add` on a binary path): never lose either copy and do not emit a text `SyncConflict`. Keep the local file at `path` (uploading it if `<= MAX_ATTACHMENT_BYTES`), fetch remote bytes and save them beside it in the same folder using `uniqueAssetName` with ` (conflict)` before the extension (e.g. `pic (conflict).png`), adding that conflict copy to `treeChanges` (reusing `remoteSha`) and `toWriteLocal` so both devices converge with both copies.
    - Do **not** store binary files in `changedBases` (`sync-base/` stays text-only).
    - Empty-repo bootstrap (`head === null`): prefer a text file for `firstPath`; if only binary files exist, skip any over `MAX_ATTACHMENT_BYTES` and use `remote.createFirstFileBytes`.

## Screenshots
None (core storage, Rust fs, and sync only; no UI changes).

## Tests
- `tests/attachments.test.ts` and `src-tauri/tests/notes_fs_bytes.rs`. Make both pass. Don't edit them.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Editor UI: pasting/dropping/inserting images, inline image widgets, lightbox, formatted copy of images (task 045).
- Non-image attachment chips and opening attachments in external apps (task 046).
- Cleaning up unreferenced/orphaned images automatically.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] No new dependencies (neither npm nor Cargo).
- [x] Pull request opened with the description from `AGENTS.md`.
