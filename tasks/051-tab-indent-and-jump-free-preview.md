# Task 051: Tab indentation & jump-free live preview (links, page links, images)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fix two major editor friction points from daily use:
1. **Tab (`\t`) indentation for lists & checklists** (in both the editor and Notion importer), while staying backwards-compatible with existing space-indented notes — so the cursor never lands mid-spaces on nested items.
2. **Jump-free live preview (Option A — atomic chips, never expanding raw Markdown on cursor entry):**
   - **Web links `[label](url)`, autolinks `<url>`, and bare URLs:** always render cleanly as atomic link widgets (never pop `[` / `](url)` or full long URLs open when the cursor touches them). Show the URL in a browser-style hover tooltip (`title`), open `LinkPopup` on click/tap, and edit via `Edit` / `Ctrl+K`.
   - **`[[Page links]]`:** same Option A behavior — always render as atomic widgets with target path in the hover tooltip, click/tap opens `PageLinkPopup`, edit via `Edit`.
   - **Images (`![](.../.assets/...)`):** always replace the raw Markdown image syntax with the rendered image (never show `![](...)` text above the image or pop it back on cursor entry), and after pasting/inserting an image place the cursor on a new line right below it.

## Read first
- `src/editor/lists.ts`, `src/editor/list-keymap.ts`, `src/editor/checkboxes.ts`, `src/editor/text-menu.ts`, and `tests/lists.test.ts`.
- `src/core/notion-import.ts` (`renderListElement`, `convertNotionMarkdown`) and `tests/notion-import.test.ts`.
- `src/editor/links.ts`, `src/editor/links-extension.ts`, `src/ui/LinkPopup.tsx`, `src/editor/page-links-extension.ts`.
- `src/editor/images-editor.ts`, `src/editor/images-extension.ts`, `src/ui/Editor.tsx`.

## Steps

### 1. Tab (`\t`) indentation for lists & checklists
- **`src/editor/lists.ts`:**
  - Update `parseListItem(line)` to accept both spaces and tabs in leading whitespace (`/^([ \t]*)([-*+]|(\d+)([.)]))( |$)/`). Keep `ListItem` fields unchanged (`indent` remains the character count of leading whitespace, so `line.slice(0, item.indent)` and `checkboxes.ts` / `format.ts` / `folding.ts` offsets stay exact).
  - Add an internal visual-indent helper (e.g. `indentWidth(line, indent, tabWidth = 2)` where `\t` counts as `tabWidth` columns and `" "` counts as `1`) and use it when comparing nesting levels (`findNumberedRun`, `findNearestNumbered`, `collectMoveBlock`, and the `aboveItem` check in `applyShift`), so `\t`-indented, space-indented, and mixed legacy lists all compare depth accurately.
  - **`listEnter(s, unit)`:** preserve the current line's exact leading whitespace (`lines[lc.line].slice(0, item.indent)`) instead of `" ".repeat(item.indent)`, so `\t`-indented lists continue with `\t` and legacy space-indented lists continue with spaces.
  - **`listOutdent(s, unit)` (`applyShift(..., -1)`):**
    - When `unit === "\t"`: if the line starts with `"\t"`, remove `1` leading `"\t"`; otherwise (legacy space-indented line), remove up to `2` leading spaces (`Math.min(leadingSpaces, 2)`).
    - When `unit` is spaces (e.g. `"  "` or `"    "`, used by existing v1 tests): if the line starts with `"\t"`, remove `1` leading `"\t"`; otherwise remove `Math.min(item.indent, unit.length)` spaces as before.
  - Keep all existing `tests/lists.test.ts` behavior 100% intact.
- **`src/editor/list-keymap.ts` & `src/ui/Editor.tsx`:**
  - Change `DEFAULT_UNIT` in `list-keymap.ts` to `"\t"`.
  - Allow `listEditingExtension(unit: string = "\t", tabSize: number = 2)` to accept the visual `tabSize` separately from `unit` (passing `EditorState.tabSize.of(tabSize)` and `listIndentVisualPlugin(tabSize)`).
  - In `Editor.tsx`, pass `listEditingExtension("\t", listIndent)` and use `"\t"` for toolbar `indent` / `outdent` actions (keeping the `listIndent` setting for visual tab width and legacy space-indented notes).
- **`src/editor/text-menu.ts`:**
  - In `setBlockType`, preserve leading `[ \t]*` (not just ` *`) for `bullet`, `number`, and `check`.
- **`src/core/notion-import.ts`:**
  - In `renderListElement` (HTML importer): emit `"\t".repeat(depth)` instead of `"  ".repeat(depth)`.
  - In `convertNotionMarkdown` (Markdown importer): outside fenced code blocks, normalize leading space-indented list/checklist lines (2 or 4 spaces per level, e.g. `"  - "` → `"\t- "`, `"    - "` → `"\t\t- "`) to `\t` per level, leaving fenced code blocks untouched.

### 2. Jump-free Option A web links & bare URLs (`src/editor/links-extension.ts`)
- Export a pure helper (tested by `tests/live-preview-and-tabs.test.ts`):
  ```ts
  export interface LinkReplacementSpec {
    from: number;
    to: number;
    label: string;
    title: string;
    kind: LinkInfo["kind"];
  }

  export function linkReplacementSpecs(state: EditorState): LinkReplacementSpec[];
  ```
  - Uses `findLinks(state)` and returns a replacement spec for **every** link regardless of cursor position:
    - `kind === "link"`: `label = link.text || shortenUrl(link.url)`, `title = link.href`.
    - `kind === "autolink"`: `label = shortenUrl(link.url)`, `title = link.href`.
    - `kind === "bare"`: `label = shortenUrl(link.url)`, `title = link.href`.
- Update `buildLinkDecorations(view)` to **always** replace every visible link `link.from..link.to` with a `LinkWidget` (class `"md-link md-link-widget"`, `title={spec.title}`, `dataset.linkFrom`, `dataset.linkTo`, `textContent={spec.label}`). Remove the cursor-inside expansion for bare URLs and the dimmed `[`/`](url)` marks.
- Register `EditorView.atomicRanges.of(...)` backed by the plugin's link decorations so Left/Right arrow steps cleanly over links and Backspace/Delete removes a link in one press without ever breaking hidden Markdown.
- Update `linkFromTarget` and `mousedown`/`click`/`touchend` handlers so clicking/tapping any `.md-link-widget` opens `LinkPopup` without moving the cursor inside the raw Markdown, `Ctrl+click` / `Cmd+click` opens the URL directly, and hover shows the native browser `title` tooltip. `Ctrl+K` (`openLinkFormForSelection`) and `Edit` in `LinkPopup` continue to open `LinkForm`.

### 3. Jump-free Option A `[[Page links]]` (`src/editor/page-links-extension.ts`)
- Export a pure helper (tested by `tests/live-preview-and-tabs.test.ts`):
  ```ts
  export interface PageLinkReplacementSpec {
    from: number;
    to: number;
    label: string;
    title: string;
    missing: boolean;
  }

  export function pageLinkReplacementSpecs(
    state: EditorState,
  ): PageLinkReplacementSpec[];
  ```
  - Returns a replacement spec for **every** `PageLink` in `pageLinksField` regardless of cursor position (`label = link.displayText`, `title = link.target`, `missing = resolvePageTarget(tree, link.target) === null`).
- Update `buildPageLinkDecorations(view)` to **always** replace every visible page link with `PageLinkWidget` (remove the `cursorOutside` branch that expanded raw `[[target|label]]`).
- Register `EditorView.atomicRanges.of(...)` backed by the plugin's page-link decorations so arrow keys step cleanly over page links and Backspace/Delete deletes them cleanly.
- Keep `[[` autocomplete (`PageLinkPicker`), click/tap `PageLinkPopup` (`Open · Edit · Remove`), and `Ctrl+click` open/create working as before.

### 4. Jump-free live-preview images (`src/editor/images-editor.ts`, `src/editor/images-extension.ts`, `src/ui/Editor.tsx`, `src/ui/App.css`)
- **`src/editor/images-editor.ts`:**
  - Keep `insertImageMarkdown(s, embeds)` unchanged so `tests/images-editor.test.ts` stays 100% compatible.
  - Export `insertImageBlock(s: TextState, embeds: readonly string[]): TextState`:
    - Returns `s` unchanged when `embeds` is empty.
    - Adds a leading `"\n"` if non-empty text precedes `s.from` on the same line, joins `embeds` with `"\n"`, and **always** ensures a `"\n"` immediately after the last embed (if `after` already starts with `"\n"`, reuse that newline instead of doubling it, otherwise insert `"\n"`).
    - Places the cursor (`from === to`) at the start of the line immediately after the last embed (i.e. right after that trailing `"\n"`).
- **`src/ui/Editor.tsx`:**
  - Update `insertImageFiles` to use `insertImageBlock` instead of `insertImageMarkdown`.
- **`src/editor/images-extension.ts`:**
  - Export a pure helper (tested by `tests/live-preview-and-tabs.test.ts`):
    ```ts
    export interface ImageReplacementSpec {
      from: number;
      to: number;
      repoPath: string;
      alt: string;
    }

    export function imageReplacementSpecs(
      docText: string,
      pagePath: string,
    ): ImageReplacementSpec[];
    ```
    - Uses `findMarkdownImages(docText, pagePath)` and returns specs for every resolved local image (`img.repoPath !== null`), independent of cursor position.
  - Update `buildImageDecorations` to **always** replace `img.from..img.to` with `Decoration.replace({ widget: new InlineImageWidget(...) })` (no raw `![](...)` text shown above the image, no `cursorOnLine` toggle).
  - Register `EditorView.atomicRanges.of(...)` on the image decorations field so arrow keys and Backspace/Delete handle images cleanly without ever revealing raw `![](...)`.
  - Keep clicking the image opening `ImageLightbox`, and check `App.css` so `.cm-image-preview-block` displays cleanly as a block inside the replaced range.

## Screenshots
Save in `tasks/screenshots/051/` (using synthetic test notes only):
1. Desktop: nested bullet & checkbox list indented with tabs (`\t`), showing clean indentation and checkboxes.
2. Desktop: note with a `[label](url)` web link, a long bare URL, and a `[[Page link]]` — all rendered cleanly with zero raw Markdown, with `LinkPopup` open on one link.
3. Desktop: note with an embedded local image showing ONLY the rendered image (no raw `![](.../.assets/...)` text above it) and cursor on the blank line right below it.

## Tests
- `tests/live-preview-and-tabs.test.ts`. Make it pass. Don't edit it.
- `tests/notion-import.test.ts` (line 173 updated for `\t` nested list output).
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Search modal, Favorites, Recent, and Trash sidebar section (that is Task 052).
- Release builds.

## Done when
- [x] Lists & checklists indent with `\t` in the editor and Notion importer, while legacy space-indented notes still work seamlessly.
- [x] Web links, autolinks, bare URLs, and `[[Page links]]` render as jump-free Option A atomic widgets with hover tooltips and click popups.
- [x] Local images hide raw `![](...)` syntax completely, and pasting/inserting an image places the cursor on a new line below it.
- [x] Screenshots saved in `tasks/screenshots/051/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
