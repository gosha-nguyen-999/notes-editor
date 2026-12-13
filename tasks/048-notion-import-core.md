# Task 048: Notion importer core (zip extraction, HTML & Markdown conversion, assets & links)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the pure TypeScript Notion `.zip` importer core (`src/core/notion-import.ts`): unpacks both **HTML** (preserving `<details>` toggles) and **Markdown & CSV** Notion exports (including nested zip-inside-a-zip), cleans page titles for safe filenames, imports images and attachments into `<Page>/.assets/` (enforcing the 10 MB limit with warnings), rewrites internal page links into `[[Page links]]`, and writes everything safely into a new `"Imported from Notion"` folder without touching existing notes. The **Import from Notion…** UI dialog comes in task 049. Task 047 must be merged first.

## Approved dependency
- **`fflate`** (user-approved npm dependency, MIT, zero sub-dependencies, works on Windows, Android, and future web). Install with `npm install fflate`. Add no other dependencies.

## Read first
- `docs/DECISIONS.md`: section 2, V3 feature 5 ("Notion importer"), and section 1 ("Notes and nested pages", "Page name rules").
- `src/core/fs.ts`, `src/core/names.ts` (`cleanPageName`, `findClash`), `src/core/pages.ts` (`listSiblingNames`, `mdPath`), `src/core/page-links.ts` (`formatPageLink`), `src/core/attachments.ts` (`MAX_ATTACHMENT_BYTES`, `cleanAssetFileName`, `uniqueAssetName`, `isImageFileName`, `formatImageMarkdown`, `pageAssetsDir`), `src/editor/attachments-editor.ts` (`formatAttachmentMarkdown`).

## Core logic

Pure TypeScript in `src/core/notion-import.ts` (no DOM / no `DOMParser`, runs in Node tests as well as Tauri and web). The tests rely on these exact names:
```ts
import type { FileSystem } from "./fs";

export interface NotionImportProgress {
  phase: "extracting" | "importing";
  done: number;
  total: number;
  currentPage?: string;
}

export interface NotionImportWarning {
  sourcePath: string;
  reason: "too-large" | "missing-asset" | "unsupported-file" | "invalid-zip-entry";
  message: string;
}

export interface NotionImportResult {
  rootPath: string;          // e.g. "Imported from Notion" (or "Imported from Notion (2)")
  pagesImported: number;
  imagesImported: number;
  attachmentsImported: number;
  warnings: NotionImportWarning[];
}

export interface NotionConvertContext {
  /** Destination page path (e.g. "Imported from Notion/Work/Week 2"). */
  pagePath: string;
  /** Resolves a relative link/src or Notion URL to a target `[[Page link]]` path, or null. */
  resolvePageLink: (href: string) => string | null;
  /** Copies/resolves a relative asset path into `<pagePath>/.assets/<fileName>` and returns the saved fileName, or null if missing/too-large. */
  importAsset: (src: string) => string | null;
}

export interface NotionImportOptions {
  fs: FileSystem;
  zipBytes: Uint8Array;
  rootFolderName?: string;   // default "Imported from Notion"
  onProgress?: (progress: NotionImportProgress) => void;
}

/** Strips Notion's trailing ` <32-hex-id>` suffix from a file stem or folder name. */
export function stripNotionId(rawName: string): { title: string; notionId: string | null };

/** Cleans a Notion title into a valid Notes Editor page name (NFC, forbidden/control chars replaced,
 *  Windows reserved names guarded, 255-byte UTF-8 limit; falls back to "Untitled"). */
export function cleanImportedTitle(rawTitle: string): string;

/** Converts a Notion HTML export page into clean Markdown (headings, paragraphs, bold/italic/strike/code,
 *  nested lists, checkboxes, `<details>` toggles, blockquotes/callouts, code fences, dividers, tables,
 *  `[[Page links]]`, local images, and attachments). Pure TS — does not use DOMParser. */
export function notionHtmlToMarkdown(html: string, ctx: NotionConvertContext): string;

/** Extracts a Notion `.zip` (HTML or Markdown, including nested zip-inside-zip) and writes the imported
 *  pages and assets into a fresh top-level folder under `opts.fs`. */
export function importNotionZip(opts: NotionImportOptions): Promise<NotionImportResult>;
```

### Exact rules (see `tests/notion-import.test.ts`)
1. **Zip extraction & safety (`fflate.unzipSync`):**
   - Reject corrupt/invalid zips with a clear `Error`.
   - Normalize entry paths (`\` → `/`, strip leading `./` and `/`). Skip directory entries, `__MACOSX/...`, `.DS_Store`, `Thumbs.db`, and unsafe paths containing `..` or `\0` (emit `"invalid-zip-entry"` warning for unsafe paths, never escape `fs`).
   - **Nested zip-inside-a-zip:** Notion exports often wrap `Export-....zip` inside an outer `.zip`. Recursively unpack nested `.zip` files (up to depth 3), combining all extracted entries into one virtual file map.
   - **Zip-bomb guard:** track total extracted bytes across all entries and abort with a clear error if total extracted size exceeds `250 * 1024 * 1024` (250 MiB).
   - **Root unwrapping:** if every extracted entry sits under a single top-level wrapper folder that has no sibling `.html`/`.md` page file of the same name (e.g. `Export-1234/...` or `Private & Shared/...`), strip that wrapper folder so imported pages sit directly inside `rootPath`.
2. **Page discovery, titles & deduplication:**
   - Support both `.html` and `.md` page files (auto-detected per file; ignore `.csv` database tables with no crash — optionally record a warning or leave unlinked CSVs out).
   - **`stripNotionId(rawName)`:** trims whitespace and strips a trailing ` [0-9a-fA-F]{32}` (32 hex chars preceded by whitespace). Returns `{ title, notionId: id.toLowerCase() }` when matched, or `{ title: trimmed, notionId: null }`.
   - **`cleanImportedTitle(rawTitle)`:** NFC-normalises, replaces forbidden filename chars (`\ / : * ? " < > |` and control chars `\x00-\x1f`) with `-`, collapses whitespace, trims leading/trailing spaces and dots, guards Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`), and trims to stay safely under 255 UTF-8 bytes (accounting for `.md`) so `cleanPageName(result).ok` is always `true`. Falls back to `"Untitled"`.
   - **Folder-to-page matching:** in Notion exports, a page `Work <id>.html` (or `.md`) has its child pages and assets in the sibling folder `Work <id>/` (or `Work/` without the ID in some exports). Match each folder to its sibling page by exact stem, by matching `notionId`, or by cleaned title so child pages nest cleanly under their parent page!
   - **Sibling deduplication:** if two sibling pages clean to the same name (NFC, case-insensitively), suffix the second with ` (2)`, ` (3)`, …
   - **Destination root folder:** clean `opts.rootFolderName ?? "Imported from Notion"` and deduplicate against existing top-level pages/folders in `opts.fs` (`"Imported from Notion"`, `"Imported from Notion (2)"`, …). Write an empty `${rootPath}.md` (and empty `.md` files for any folder-only intermediate nodes) so the imported tree has zero folder-only gaps.
3. **HTML → Markdown (`notionHtmlToMarkdown`):**
   - Pure-TS HTML parser (no `DOMParser` or external HTML library): decodes named (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&apos;`, `&nbsp;`) and numeric (`&#123;`, `&#x1F680;`) entities, ignores `<head>`, `<style>`, `<script>`, and `<svg>`.
   - `<h1 class="page-title">` → `# Title` (if present in `<header>`), plus `<h1>`/`<h2>`/`<h3>` → `# `/`## `/`### `, `<h4>`–`<h6>` → `#### `–`###### `.
   - **Toggles:** `<details>` (including Notion's `<ul class="toggle"><li><details><summary>...</summary>...</details></li></ul>`) →
     ```markdown
     <details>
     <summary>Title</summary>

     body

     </details>
     ```
     (Use `<details open>` when the `open` attribute is present.) Support nested toggles cleanly.
   - **Checkboxes / to-dos:** `<ul class="to-do-list">` items containing `class="checkbox checkbox-on"` (or `<input type="checkbox" checked>`) → `- [x] ...`, `checkbox-off` (or unchecked input) → `- [ ] ...`, preserving nested child lists with 2-space indent per level.
   - **Lists:** `<ul>` → `- `, `<ol>` → `1. `, `2. `, … with 2-space indent per nesting level.
   - **Inline formatting:** `<strong>`/`<b>` → `**…**`, `<em>`/`<i>` → `*…*`, `<s>`/`<del>` → `~~…~~`, inline `<code>` → `` `…` ``, `<br>` → `\n`.
   - **Code blocks:** `<pre><code>` → fenced ```` ```lang\n...\n``` ```` (reading `language-xxx` class if present).
   - **Blockquotes & callouts:** `<blockquote>` and `<figure class="callout">` → `> ...`.
   - **Dividers:** `<hr>` → `---`.
   - **Tables:** `<table>` → GFM pipe table (`| col1 | col2 |\n| --- | --- |\n| ... |`).
   - **Links & `<figure class="link-to-page">`:**
     - If `ctx.resolvePageLink(href)` returns a page path `target`: emit `formatPageLink(target, labelIfDifferentFromShortTitle)`.
     - Else if `href` is a local non-image relative file and `ctx.importAsset(href)` returns `savedName`: emit `formatAttachmentMarkdown(ctx.pagePath, savedName, label)`.
     - Else if `href` is an external URL (`https://`, `http://`, `mailto:`, `slack://`, etc.): emit `[label](href)` (or `href` if label equals href).
   - **Images (`<img>`):**
     - If `src` is a relative local path and `ctx.importAsset(src)` returns `savedName`: emit `formatImageMarkdown(ctx.pagePath, savedName, alt)`.
     - Else if external `http(s)://`: emit `![alt](src)`.
4. **Markdown export conversion:**
   - For `.md` pages inside a Notion Markdown export:
     - Rewrite `![alt](target)` pointing to local zip files by importing the file into `<pagePath>/.assets/` and emitting `formatImageMarkdown`.
     - Rewrite `[label](target)` pointing to another imported Notion page (relative `.md` path or `notion.so` URL with matching 32-hex ID) into `formatPageLink(targetPath, labelIfDifferent)`.
     - Rewrite `[label](target)` pointing to a local non-image file in the zip by importing into `<pagePath>/.assets/` and emitting `formatAttachmentMarkdown`.
     - Preserve code fences and inline code spans untouched.
5. **Assets & 10 MB limit:**
   - Copy referenced images and attachments from the zip into `<pagePath>/.assets/<uniqueCleanedName>` via `fs.writeBytes`.
   - If a referenced asset exceeds `MAX_ATTACHMENT_BYTES` (10 MiB): skip writing it, push a `"too-large"` warning to `result.warnings`, and leave the import continuing cleanly.
   - If a referenced local asset is not found in the zip: push a `"missing-asset"` warning and keep going cleanly.
   - Count `imagesImported` (files where `isImageFileName` is true) and `attachmentsImported` (non-image files) accurately in `NotionImportResult`.

## Screenshots
None (pure core logic and zip/HTML/Markdown importer; UI comes in task 049).

## Tests
- `tests/notion-import.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- **Import from Notion…** dialog UI, file picker button, and progress/summary screens (task 049).
- Importing Notion `.csv` databases as markdown tables or Kanban boards.
- Notion API live sync (export zip only).

## Done when
- [x] `fflate` installed (`package.json` + `package-lock.json`); no other new dependencies.
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
