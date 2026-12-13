# Task 049: Notion importer UI (App menu action, `.zip` picker, progress & summary dialog)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Wire the Notion importer core (`src/core/notion-import.ts` from task 048) into the app UI: add **Import from Notion…** to the sidebar App menu (`⋯`), open a lightweight modal dialog (`NotionImportDialog`) to pick a Notion `.zip` export, show live import progress, display a clear summary (pages/images/attachments imported + collapsible warnings list), refresh and expand the imported folder in the sidebar, open the first imported page, and notify sync so GitHub-connected devices upload the imported notes. Task 048 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, V3 feature 5 ("Notion importer").
- `src/core/notion-import.ts` (`importNotionZip`, `NotionImportProgress`, `NotionImportResult`, `NotionImportWarning`).
- `src/platform/index.ts` (`pickFiles`, `pickImageFiles`, `pickAttachmentFiles`).
- `src/ui/PageTree.tsx` (App menu `⋯`), `src/ui/PageHistoryDialog.tsx` and `src/ui/NotesFolderDialog.tsx` (dialog patterns and styling), `src/ui/App.tsx` (`flushBeforeAction`, `notifyStructuralChange`, `expanded`, `openPage`).

## Steps

### 1. Platform file picker (`src/platform/index.ts`)
- Update the private `pickFiles(accept?: string, multiple = true)` helper to accept an optional `multiple` boolean (default `true`, preserving existing `pickImageFiles` and `pickAttachmentFiles` behaviour).
- Export `pickNotionZipFile(): Promise<PickedImageFile | null>` that calls `pickFiles(".zip,application/zip,application/x-zip-compressed", false)` and returns the first picked file or `null` if cancelled.
- No Rust changes or new dependencies needed (the HTML file input works on Windows WebView2, Android WebView, and future web).

### 2. Pure UI formatting helpers (`src/core/notion-import-ui.ts`)
Pure TypeScript with no React or DOM imports. The tests in `tests/notion-import-ui.test.ts` rely on these exact names:
```ts
import type {
  NotionImportProgress,
  NotionImportResult,
  NotionImportWarning,
} from "./notion-import";
import type { TreeNode } from "./pages";

export interface ImportSummaryDisplay {
  headline: string;
  details: string;
  hasWarnings: boolean;
}

export interface WarningGroup {
  reason: NotionImportWarning["reason"];
  label: string;
  items: NotionImportWarning[];
}

export function formatImportProgress(progress: NotionImportProgress): string;
export function formatImportSummary(result: NotionImportResult): ImportSummaryDisplay;
export function groupImportWarnings(warnings: NotionImportWarning[]): WarningGroup[];
export function formatImportError(err: unknown): string;
export function firstImportedPagePath(
  result: NotionImportResult,
  tree: TreeNode[],
): string | null;
```
Exact rules (see `tests/notion-import-ui.test.ts`):
- **`formatImportProgress(progress)`**:
  - `phase === "extracting"` → `"Unpacking zip…"`
  - `phase === "importing"`:
    - If `total <= 0` → `"Importing…"`
    - If `done < total` → `` `Importing page ${done + 1} of ${total}…` `` (clamping `done` to `>= 0`)
    - If `done >= total` → `` `Finishing import (${total} ${total === 1 ? "page" : "pages"})…` ``
- **`formatImportSummary(result)`**:
  - `hasWarnings`: `result.warnings.length > 0`.
  - If `result.pagesImported === 0`:
    - `headline`: `"No Notion pages found in this zip."`
    - `details`: `"Make sure you exported from Notion as HTML or Markdown & CSV."`
  - Otherwise:
    - `headline`: `` `Imported into "${result.rootPath}"` ``
    - `details`: comma-separated counts — always includes `${pagesImported} page(s)`, plus `${imagesImported} image(s)` when `imagesImported > 0`, plus `${attachmentsImported} attachment(s)` when `attachmentsImported > 0`, using singular for `1` and plural otherwise (e.g. `"12 pages, 4 images, 1 attachment"`).
- **`groupImportWarnings(warnings)`**:
  - Groups warnings by `reason` in this fixed order: `"too-large"`, `"missing-asset"`, `"invalid-zip-entry"`, `"unsupported-file"`. Omit groups with zero items.
  - Labels:
    - `"too-large"` → `"Files over 10 MB (skipped)"`
    - `"missing-asset"` → `"Missing images or files"`
    - `"invalid-zip-entry"` → `"Skipped unsafe zip entries"`
    - `"unsupported-file"` → `"Unsupported files"`
- **`formatImportError(err)`**:
  - If `err instanceof Error` and `err.message.trim()` is non-empty, return `err.message.trim()`.
  - Otherwise return `"Couldn't import the Notion zip file."`.
- **`firstImportedPagePath(result, tree)`**:
  - Finds the top-level node in `tree` with `node.path === result.rootPath`.
  - If not found, return `null`.
  - If `node.children.length > 0`, return `node.children[0].path` (so the user lands directly on their first real Notion page rather than the empty wrapper page).
  - Otherwise return `node.path`.

### 3. Import dialog (`src/ui/NotionImportDialog.tsx`)
Reuse the existing modal styles (`dialog-backdrop`, `dialog-card`, theme CSS variables) in `src/ui/App.css`, responsive for both desktop and narrow (~390px) mobile viewports:
- **Idle state:**
  - Title: `Import from Notion`
  - Brief instructions:
    - *"Export your Notion pages as **HTML** (recommended, keeps toggles) or **Markdown & CSV**, then choose the `.zip` file below."*
    - *"Your existing notes won't be changed — imported pages go into a new folder."*
  - Primary button: **`Choose .zip file…`**; secondary button: **`Cancel`**.
  - `Escape` and backdrop click close the dialog when not importing.
- **Importing state:**
  - Shows the chosen filename, `formatImportProgress(progress)`, optional `progress.currentPage` (ellipsized), and a lightweight progress bar (indeterminate while `"extracting"`, determinate `done / total` while `"importing"`).
  - Yield one macrotask (`await new Promise((r) => setTimeout(r, 0))`) after entering the `"importing"` state so the UI paints `"Unpacking zip…"` before synchronous zip extraction begins.
  - Disable backdrop click and `Escape` while importing so the dialog cannot be dismissed mid-write.
- **Done state:**
  - Shows `headline` and `details` from `formatImportSummary(result)`.
  - When `hasWarnings` is true, renders a collapsible disclosure (`<button>` or `<details>`) showing the warning count (e.g. `⚠ 2 warnings`); expanding it renders each `WarningGroup` from `groupImportWarnings(result.warnings)` with its label and list of warning messages/paths (scrollable if long).
  - When `result.pagesImported > 0`: primary button **`Open imported notes`** (closes dialog and opens the first imported page), secondary button **`Close`**.
  - When `result.pagesImported === 0`: single **`Close`** button.
- **Error state:**
  - Shows `formatImportError(err)` in an error callout.
  - Primary button: **`Try another file…`**; secondary button: **`Close`**.

### 4. Wiring in `src/ui/PageTree.tsx` and `src/ui/App.tsx`
- Add `onImportFromNotion?: () => void` prop to `PageTree`.
- In `PageTree`'s App menu (`⋯`), add **`Import from Notion…`** (with a divider, available on both desktop and mobile in both local-only and GitHub modes).
- In `src/ui/App.tsx`:
  - Clicking **Import from Notion…** flushes unsaved edits (`await flushBeforeAction()`) and opens `NotionImportDialog`.
  - Picking a `.zip` file calls `pickNotionZipFile()` from `src/platform/index.ts`. If cancelled (`null`), stay in `idle` state.
  - Run `importNotionZip({ fs: fsRef.current, zipBytes: picked.bytes, onProgress })`.
  - On completion:
    1. Reload the page tree (`const nextTree = await storeRef.current!.listTree(); setTree(nextTree);`).
    2. Expand `result.rootPath` in the sidebar (`expanded` set) so imported pages are immediately visible.
    3. Call `notifyStructuralChange()` so GitHub sync (when connected) uploads the newly imported pages and assets.
    4. Pass the target open path (`firstImportedPagePath(result, nextTree)`) so clicking **Open imported notes** closes the dialog, closes Trash if open, and calls `openPage(targetPath)`.

## Screenshots
Save in `tasks/screenshots/049/` (using a synthetic test Notion `.zip` — **never** a real user Notion export or real notes repo!):
1. Desktop: App menu (`⋯`) showing **Import from Notion…**.
2. Desktop: **Import from Notion** dialog in idle state (instructions + `Choose .zip file…`).
3. Desktop: Import complete summary dialog showing imported counts and the expanded warnings section.
4. Desktop: Imported folder expanded in the sidebar with an imported page open in the editor (showing heading, toggle, checkbox, image or `[[Page link]]`).
5. Mobile / narrow (~390px): **Import from Notion** dialog (idle or summary) showing clean layout with no overflow.

## Tests
- `tests/notion-import-ui.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Changes to `src/core/notion-import.ts` conversion rules (unless a trivial bug blocks UI wiring — note anything else in the PR description).
- Drag-and-drop `.zip` import onto the sidebar.
- Release builds or installer packaging (we'll test and polish after merging).

## Done when
- [x] `pickNotionZipFile()` added to `src/platform/index.ts` (no direct Tauri calls from UI; no new dependencies).
- [x] `src/core/notion-import-ui.ts` implemented and `tests/notion-import-ui.test.ts` passes.
- [x] `NotionImportDialog` wired to App menu (`⋯`) in `PageTree.tsx` and `App.tsx`, refreshing tree, expanding imported root, and triggering `notifyStructuralChange()`.
- [x] Screenshots saved in `tasks/screenshots/049/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
