# Task 045: Images in the editor (paste, drop, insert & inline preview)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Wire images into the editor: paste or drag-and-drop images directly into a note, pick image files via an **Insert image** button/menu action (works on Windows and Android), display inline image previews below their markdown lines with a click-to-zoom lightbox, and render image embeds cleanly in **Copy as formatted text**. Task 044 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", feature 4 (and 13 Dec change-log entry on `<Page>/.assets/<file>` and 10 MB limit).
- `src/core/attachments.ts` (`savePageAsset`, `resolveAssetLink`, `formatImageMarkdown`, `isImageFileName`, `mimeForFileName`, `AttachmentError`).
- `src/editor/paste-extension.ts`, `src/editor/page-links-extension.ts`, `src/editor/copy-formatted.ts`, `src/platform/index.ts`, `src/ui/Editor.tsx`, `src/ui/PageView.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`, `src-tauri/tauri.conf.json`.

## Core logic

Pure TypeScript in `src/editor/images-editor.ts` (no DOM, runs in Node tests). The tests rely on these exact names:
```ts
import type { TextState } from "./lists";

export interface MarkdownImage {
  from: number;           // offset of "!"
  to: number;             // offset right after ")"
  lineNumber: number;     // 1-based line number where the image ends
  alt: string;            // raw alt text between "[" and "]"
  rawTarget: string;      // destination inside "(...)" (trimmed, outer <...> stripped if present)
  repoPath: string | null; // resolveAssetLink(pagePath, rawTarget), or null if external/non-asset
}

/** All markdown image embeds `![alt](target)` in `text` (sorted by `from`),
 *  skipping fenced code blocks and inline backtick code spans.
 *  Resolves local page assets against `pagePath` via `resolveAssetLink`. */
export function findMarkdownImages(text: string, pagePath: string): MarkdownImage[];

/** Inserts one or more markdown image embeds at `s.from..s.to`, placing them cleanly on their own lines:
 *  adds a leading "\n" if text precedes `s.from` on the same line, joins `embeds` with "\n",
 *  and adds a trailing "\n" if text follows `s.to` on the same line.
 *  Cursor lands right after the last inserted embed. Returns `s` unchanged when `embeds` is empty. */
export function insertImageMarkdown(
  s: TextState,
  embeds: readonly string[],
): TextState;

/** User-facing message for an error while adding an image. */
export function formatAttachmentError(err: unknown): string;

/** Clean fallback label for Copy as formatted text:
 *  `[Image: ${alt}]` when trimmed `alt` is non-empty;
 *  otherwise `[Image: ${decodedFileName}]` from the last path segment of `rawTarget`;
 *  otherwise `[Image]`. */
export function imageFormattedFallback(alt: string, rawTarget: string): string;
```

Exact rules (see `tests/images-editor.test.ts`):
- **`findMarkdownImages(text, pagePath)`:**
  - Matches `![alt](target)` (with optional whitespace and optional `"title"` / `'title'` inside `(...)`, optional `<...>` angle brackets around `target`, and balanced parentheses inside non-angle targets).
  - Skips fenced code blocks (` ``` ` / `~~~`), inline backtick spans, backslash-escaped `\![alt](target)`, and `![[...]]` wiki-style embeds.
  - `lineNumber` is 1-based (`1` for the first line).
  - `repoPath` is `resolveAssetLink(pagePath, rawTarget)` (so local page assets like `Week%202/.assets/shot.png` resolve to `Work/Week 2/.assets/shot.png`, while external `https://...` or non-`.assets` paths get `null`).
- **`formatAttachmentError(err)`:**
  - `AttachmentError` `"too-large"` → `"Image is too large (max 10 MB)."`
  - `AttachmentError` `"empty"` → `"Image file is empty."`
  - `AttachmentError` `"unsupported-type"` → `"Unsupported image format."`
  - Any other error → `"Couldn't add image."`
- **Formatted copy (`src/editor/copy-formatted.ts`):**
  - Handle `case "Image":` in `renderInlineNode`: extract alt text and `URL` destination, render `imageFormattedFallback(alt, rawUrl)` (HTML-escaped in `html`, plain in `text`).
  - Keep raw HTML `<img ...>` escaped as literal text (all existing `tests/copy-formatted.test.ts` cases must keep passing).

## Editor, platform & Tauri config
- **`src-tauri/tauri.conf.json`:**
  - Add `blob:` to `img-src` in CSP (`img-src 'self' asset: http://asset.localhost data: blob:`) so `URL.createObjectURL(blob)` renders local image previews while external `http:`/`https:` images stay blocked.
  - Set `"dragDropEnabled": false` on the main window so HTML5 `dragover` / `drop` (`event.dataTransfer.files`) works cleanly inside the WebView.
- **Platform helper (`src/platform/index.ts`):**
  - Add `pickImageFiles(): Promise<Array<{ name: string; type: string; bytes: Uint8Array }>>` using a hidden `<input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif" multiple />` (works on Windows, Android, and future web without extra dependencies).
- **Inline image preview (`src/editor/images-extension.ts`):**
  - CodeMirror 6 `StateField` that scans `findMarkdownImages(state.doc.toString(), pagePath)` and places a block widget (`Decoration.widget({ widget, block: true, side: 1 })`) immediately after the end of each line containing a local page-asset image (`img.repoPath !== null`).
  - Loads image bytes through `notesFileSystem().readBytes(repoPath)` → `Blob` (`mimeForFileName(repoPath)`) → `URL.createObjectURL(blob)`, cached per editor/session and revoked cleanly on page change or unmount (no memory leaks). Never fetches remote external URLs.
  - Preview image styling: `max-width: 100%`, `max-height: 420px`, `object-fit: contain`, subtle `1px solid var(--border)` and `var(--radius)`, `cursor: zoom-in`. Clicking/tapping opens a simple full-size **lightbox overlay** (centred image on dimmed backdrop, close button `×`, Esc or backdrop click closes).
  - If the asset file is missing or unreadable, render a compact muted placeholder (`"Image not found: <fileName>"`) instead of a broken image icon.
  - Keep the raw markdown line editable above the preview (dimming the `![...](...)` syntax slightly when the cursor is not on that line).
- **Paste & drag-and-drop (`src/editor/paste-extension.ts` / `src/ui/Editor.tsx`):**
  - **Paste:** before URL/HTML paste, inspect `event.clipboardData.items` / `event.clipboardData.files` for image files (`file.type.startsWith("image/")` or `isImageFileName(file.name)`). When present, `event.preventDefault()`, save each via `savePageAsset({ fs: notesFileSystem(), pagePath, bytes, fileName: file.name || undefined, mimeType: file.type, imagesOnly: true })`, insert all embeds in one undo step using `insertImageMarkdown`, and trigger `notifyStructuralChange()` so sync picks up the new `.assets/` file.
  - **Drag & drop:** handle `dragover` (show a subtle drop-target outline on the editor while dragging files) and `drop` on the editor to save dropped image files (moving cursor to the drop coordinates when available, or using the current selection) and insert embeds in one undo step. If non-image or oversized (> 10 MB) files are dropped/pasted, show `showNoticeToast(formatAttachmentError(err))`.
- **Insert image action:**
  - **Desktop (`PageView.tsx`):** add a subtle **Insert image** icon button (tooltip/aria-label `"Insert image"`) on the right side of the page header bar when a page is open (calls `pickImageFiles()`, saves and inserts at cursor).
  - **Phone & page menu (`RowMenu.tsx`):** add optional `onInsertImage?: () => void` (**Insert image…**) in the phone page bottom sheet right under **Find in page** (do **not** modify `TOOLBAR_ITEMS` in `src/editor/toolbar.ts` so all toolbar tests stay green).

## Screenshots
Sample tree + small fixture PNG only (never a real notes repo or token).
- Windows:
  - `windows-inline-image.png` (an open page showing a pasted/inserted image rendered inline below its markdown line, plus the **Insert image** header button);
  - `windows-lightbox.png` (clicking the inline image to open the full-size lightbox);
  - `windows-image-missing.png` (a page referencing a missing `.assets/missing.png` showing the muted placeholder).
- Android emulator: `android-inline-image.png` (an open page on phone displaying an inline image preview cleanly within the narrow viewport).
- Check, no screenshot: paste/drop an image into `Work/Week 2`, verify the file is written under `Work/Week 2/.assets/`, rename `Work/Week 2` to `Week 3` and verify the inline image still renders without breaking; copy the page with **Copy as formatted text** and verify `[Image: ...]` appears instead of raw `![...]`.

## Tests
- `tests/images-editor.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests (including `tests/toolbar.test.ts`, `tests/copy-formatted.test.ts`, and `tests/attachments.test.ts`) must still pass.

## Out of scope
- Non-image file attachments (PDF, zip, etc.) and opening attachments in external apps (task 046).
- Image resizing/cropping/captions editor, fetching remote `https://` images inline.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/045/` and the live checks described in the pull request.
- [x] No new dependencies (neither npm nor Cargo).
- [x] Pull request opened with the description from `AGENTS.md`.
