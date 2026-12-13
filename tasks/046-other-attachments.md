# Task 046: Other attachments (non-image files)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Complete V2 feature 4 ("Images and attachments") by supporting non-image file attachments (PDF, zip, docs, CSV, etc., up to the 10 MB limit): attach via a header button / phone menu action, drag-and-drop, or clipboard file paste; display local attachment links as clickable chips in the editor; and safely open attachments in the system default app while blocking executable file types. Task 045 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", feature 4 (and 13 Dec change-log entry).
- `src/core/attachments.ts`, `src/editor/images-editor.ts`, `src/editor/images-extension.ts`, `src/editor/links-extension.ts`, `src/editor/paste-extension.ts`.
- `src/platform/index.ts`, `src/ui/Editor.tsx`, `src/ui/PageView.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.
- `src-tauri/src/notes_fs.rs`, `src-tauri/src/lib.rs` (`open_external`, `tauri_plugin_opener`).

## Core logic

### 1. Pure TypeScript (`src/editor/attachments-editor.ts`)
No DOM, runs in Node tests. The tests rely on these exact names:
```ts
import type { TextState } from "./lists";

export interface MarkdownAttachment {
  from: number;       // offset of "["
  to: number;         // offset right after ")"
  lineNumber: number; // 1-based line number
  label: string;      // raw link label between "[" and "]"
  rawTarget: string;  // destination inside "(...)" (trimmed, outer <...> stripped)
  repoPath: string;   // resolved local page asset path via resolveAssetLink
  fileName: string;   // last segment of repoPath
}

export const BLOCKED_ATTACHMENT_EXTENSIONS: ReadonlySet<string>;

export function isBlockedAttachmentFile(fileName: string): boolean;
export function formatAttachmentMarkdown(pagePath: string, fileName: string, label?: string): string;
export function formatAssetEmbed(pagePath: string, fileName: string): string;
export function findMarkdownAttachments(text: string, pagePath: string): MarkdownAttachment[];
export function insertAttachmentMarkdown(s: TextState, embeds: readonly string[]): TextState;
export function formatFileAttachmentError(err: unknown): string;
```

Exact rules (see `tests/attachments-editor.test.ts`):
- **`BLOCKED_ATTACHMENT_EXTENSIONS`:** lowercase extensions with leading dot that must not be launched via the OS opener: `.exe`, `.bat`, `.cmd`, `.com`, `.msi`, `.ps1`, `.vbs`, `.vbe`, `.js`, `.jse`, `.wsf`, `.wsh`, `.scr`, `.pif`, `.lnk`, `.hta`, `.reg`, `.sh`, `.apk`.
- **`isBlockedAttachmentFile(fileName)`:** extracts the lowercase extension after the last `.` in the basename and returns `BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)`. Returns `false` for extensionless names or normal documents (`.pdf`, `.zip`, `.docx`, `.txt`, `.csv`, `.png`, etc.).
- **`formatAttachmentMarkdown(pagePath, fileName, label = fileName)`:** returns `[${cleanLabel}](${formatAssetLinkTarget(pagePath, fileName)})` where `cleanLabel` replaces `\r`, `\n`, `[`, `]` with spaces, collapses consecutive whitespace, and trims (falling back to `fileName` if blank).
- **`formatAssetEmbed(pagePath, fileName)`:** returns `formatImageMarkdown(pagePath, fileName)` when `isImageFileName(fileName)` is true, otherwise `formatAttachmentMarkdown(pagePath, fileName)`.
- **`findMarkdownAttachments(text, pagePath)`:**
  - Finds non-image markdown links `[label](target)` (with optional `<...>` angle brackets, balanced parentheses, and optional `"title"` / `'title'`) whose `resolveAssetLink(pagePath, rawTarget)` returns a non-null `repoPath`.
  - Skips `![...](...)` image embeds, `[[...]]` wiki page links, fenced code blocks (` ``` ` / `~~~`), inline backtick spans, and backslash-escaped `\[...]`.
  - Returns matches sorted by `from` with 1-based `lineNumber` and `fileName` (last `/` segment of `repoPath`).
- **`insertAttachmentMarkdown(s, embeds)`:** same clean line-separation behaviour as `insertImageMarkdown` (can delegate to `insertImageMarkdown`).
- **`formatFileAttachmentError(err)`:**
  - `AttachmentError` `"too-large"` → `"File is too large (max 10 MB)."`
  - `AttachmentError` `"empty"` → `"File is empty."`
  - Any other error → `"Couldn't attach file."`
  - Do **not** alter `formatAttachmentError` in `src/editor/images-editor.ts` (keeps `tests/images-editor.test.ts` green).

### 2. Safe native file opening (`src-tauri/src/notes_fs.rs`, `src-tauri/src/lib.rs`, `src/platform/index.ts`)
- **`src-tauri/src/notes_fs.rs`:** add:
  ```rust
  pub fn is_blocked_attachment_extension(path: &str) -> bool;
  pub fn resolve_attachment_for_open(&self, path: &str) -> Result<PathBuf, String>;
  ```
  Rules for `resolve_attachment_for_open(&self, path)`:
  1. Validates `path` is a `<Page>/.assets/<file>` relative path (at least 3 `/` segments, second-to-last segment is `".assets"`, none of the page segments or filename starts with `"."`, passes `self.resolve(path, false)` so no `..`, `\`, `:`, `\0`, leading/trailing `/`).
  2. Rejects blocked extensions via `is_blocked_attachment_extension(path)` with `"This file type can't be opened directly."`.
  3. Verifies the resolved path exists and is a regular file (not a directory); returns `Err("Attachment not found.")` if missing.
  4. Returns the resolved `PathBuf` (use `display_path(&full)` when passing to `app.opener().open_path(...)`).
- **`src-tauri/src/lib.rs`:** add and register `#[tauri::command] async fn open_attachment(app: AppHandle, roots: State<'_, FsRoots>, path: String) -> Result<(), String>` calling `roots.with_root("notes", |nfs| nfs.resolve_attachment_for_open(&path))` and then `app.opener().open_path(notes_fs::display_path(&full), None::<&str>)`.
- **`src/platform/index.ts`:**
  - Export `BLOCKED_ATTACHMENT_MESSAGE = "This file type can't be opened directly."`.
  - Add `openAttachment(repoPath: string): Promise<void>`: rejects blocked extensions upfront via `isBlockedAttachmentFile(repoPath)`, then invokes `"open_attachment"`.
  - Add `pickAttachmentFiles(): Promise<PickedImageFile[]>` (or general `PickedFile[]`, same `{ name, type, bytes }` shape) using a hidden `<input type="file" multiple />` (no `accept` restriction so PDFs, zips, docs, etc. can be chosen).

## Editor & UI
- **Attachment chip decoration (`src/editor/attachments-extension.ts`):**
  - When the cursor/selection is **outside** a `MarkdownAttachment` (`sel.to < att.from || sel.from > att.to`), replace `att.from..att.to` with a compact inline chip widget showing a small paperclip icon + `att.label || att.fileName` (styled with subtle `--bg-sidebar` background, `1px solid var(--border)`, `var(--radius)`, hover highlight, `title={att.fileName}`).
  - Clicking/tapping the chip calls `onOpenAttachment(att.repoPath, att.fileName)` (on phone without opening the soft keyboard, matching `page-links-extension.ts`).
  - When the cursor moves **inside** `att.from..att.to`, show the raw markdown `[report.pdf](Week%202/.assets/report.pdf)` so the user can edit or delete it directly.
  - Ensure `links-extension.ts` / `Editor.tsx` does **not** open `LinkPopup` or `openExternal` for links that resolve as local page assets (`resolveAssetLink(pagePath, link.url) !== null`).
- **Unified drop & paste (`src/editor/paste-extension.ts`, `src/ui/Editor.tsx`):**
  - **Drag & drop** onto the editor accepts both image files and non-image files: saves each via `savePageAsset({ fs, pagePath, bytes, fileName, mimeType, imagesOnly: false })` and formats each via `formatAssetEmbed(pagePath, saved.fileName)` (`![...]` for images, `[...]` for other files), inserting all in one undo step and calling `onAssetAdded()`.
  - **Clipboard paste:** when clipboard has file items, images continue to insert `![...]` and non-image files insert `[...]`.
  - Show `formatFileAttachmentError(err)` on size/empty/save errors when attaching general files (and keep `formatAttachmentError(err)` for image-only picker/image errors).
- **Attach file actions:**
  - **Desktop (`PageView.tsx`):** add a subtle **Attach file** paperclip icon button (`aria-label="Attach file"`, `title="Attach file"`) right next to the **Insert image** button in the page header bar.
  - **Phone (`RowMenu.tsx`):** add optional `onAttachFile?: () => void` (**Attach file…**) right under **Insert image…** in the phone page bottom sheet (do **not** touch `TOOLBAR_ITEMS`).
- **Opening an attachment:** calls `openAttachment(repoPath)`; if it throws (missing file or blocked executable type), shows the error message via `showNoticeToast(...)`.

## Screenshots
Sample tree + small fixture files only (never a real notes repo or token).
- Windows:
  - `windows-attachment-chip.png` (an open page containing an inline attachment chip like `📎 sprint-spec.pdf` alongside normal text/image, plus both **Insert image** and **Attach file** header buttons);
  - `windows-attachment-editing.png` (cursor inside the attachment link showing the raw `[sprint-spec.pdf](Week%202/.assets/sprint-spec.pdf)` markdown).
- Android emulator (or mobile viewport): `android-attachment-chip.png` (open page showing an attachment chip and/or phone menu with **Attach file…**).
- Check, no screenshot: drop a `.pdf` into `Work/Week 2`, verify it saves to `Work/Week 2/.assets/`, renders as a chip, stays intact after renaming `Work/Week 2` to `Week 3`, opens cleanly (or shows the blocked-type notice for a `.bat`/`.exe` fixture), and copies cleanly as `sprint-spec.pdf` in **Copy as formatted text**.

## Tests
- `tests/attachments-editor.test.ts` and `src-tauri/tests/open_attachment.rs`. Make both pass. Don't edit them.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Inline PDF viewer / video player / audio player inside the editor.
- Dragging attachments out of the editor to other apps.
- Automatic cleanup of unreferenced attachments.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/046/` and the live checks described in the pull request.
- [x] No new dependencies (neither npm nor Cargo).
- [x] Pull request opened with the description from `AGENTS.md`.
