# Task 050: Editor polish (clean checkboxes, text menu & `/` slash menu) + Notion importer polish

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Address the `0.2.0` user feedback and the two `Later` items from the Notion importer review in one clean, lightweight PR:
1. **Clean checkbox display:** hide the leading `- ` / `* ` / `+ ` marker on bullet checkbox lines in the editor so `- [ ] task` renders cleanly as `☐ task` (instead of `- ☐ task`), keeping raw Markdown untouched and `1. [ ] num` numbered.
2. **Lightweight text menu (Notion-style, kept minimal):**
   - **Floating selection bar** (`SelectionMenu`, desktop / non-Android): appears above selected text with a compact **Turn into ▾** menu (`Text`, `H1`, `H2`, `H3`, `Bullet list`, `Numbered list`, `To-do`, `Quote`, `Toggle`) plus inline formatting (`B`, `I`, `S`, `` `<>` ``, `Link`).
   - **`/` slash menu** (`SlashMenu`, desktop + Android): typing `/` at the start of a line or after whitespace opens a fast, filterable command popup (`Text`, `Heading 1–3`, `To-do list`, `Bullet list`, `Numbered list`, `Toggle block`, `Quote`, `Code block`, `Divider`, `Link to page`, `Image`, `File attachment`, `Today's date`).
3. **Notion importer polish (`src/core/notion-import.ts`):**
   - Convert Notion Markdown `<aside>...</aside>` callout blocks (outside fenced code blocks) into `> ` blockquotes.
   - Keep `.zip` files attached inside subfolders as ordinary attachments (only recursively unpack top-level `.zip` export parts, falling back to storing as a regular entry if unzip fails or contains no `.html`/`.htm`/`.md`/`.zip` files).

## Read first
- `src/editor/checkboxes.ts` and `tests/checkboxes.test.ts` (keep `findCheckboxes` and `toggleCheckboxes` 100% backwards-compatible).
- `src/editor/format.ts`, `src/editor/lists.ts`, `src/editor/page-links-editor.ts` (pattern for fenced-code / inline-backtick detection), `src/ui/PageLinkPicker.tsx` (floating popup positioning & keyboard navigation).
- `src/ui/Editor.tsx` (`PageLinkPicker`, `runWrapInToggle`, `openLinkFormForSelection`, `insertImageFiles`, `attachFiles`).
- `src/core/notion-import.ts` (`convertNotionMarkdown`, `extractZipEntries`).

## Steps

### 1. Clean checkbox display (`src/editor/checkboxes.ts`)
- Keep `findCheckboxes(state)` returning the exact same `{ from, to, checked, textFrom, textTo }` offsets (do not break `tests/checkboxes.test.ts`).
- Export a pure helper:
  ```ts
  export interface CheckboxWidgetRange {
    from: number;    // start of decoration replacement range
    to: number;      // end of decoration replacement range (end of "[ ]" / "[x]")
    boxFrom: number; // exact offset of "[" in the document
    checked: boolean;
  }

  export function checkboxWidgetRange(
    lineFrom: number,
    lineText: string,
  ): CheckboxWidgetRange | null;
  ```
  - Uses `parseListItem(lineText)`. Returns `null` if not a checkbox item.
  - `boxFrom = lineFrom + item.indent + item.marker.length + 1`, `to = boxFrom + 3`.
  - If `item.number === null` (bullet marker `-`, `*`, `+`): `from = lineFrom + item.indent` so the widget replaces `- [ ]` cleanly and renders `☐ task` (preserving leading indentation spaces for nested checkboxes like `  - [x] sub`).
  - If `item.number !== null` (numbered item like `1. [ ] num`): `from = boxFrom` so `1. ☐ num` keeps its number.
- Update `buildCheckboxDecorations(view)` to replace `range.from..range.to` using `checkboxWidgetRange(lineObj.from, lineObj.text)`.
- **Important:** Update `CheckboxWidget.toDOM`'s `toggle()` handler so it finds `boxFrom` via `checkboxWidgetRange(line.from, line.text)` on `view.state.doc.lineAt(pos)` (since `posAtDOM(input)` now points to `range.from`, which starts at `-` rather than `[` on bullet checkboxes!).

### 2. Pure text-menu & `/` slash-menu logic (`src/editor/text-menu.ts`)
Pure TypeScript with no React or DOM imports. `tests/editor-polish.test.ts` relies on these exact exports:
```ts
import type { TextState } from "./lists";

export type BlockType =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "number"
  | "check"
  | "quote";

export type SlashCommandId =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "todo"
  | "bullet"
  | "number"
  | "toggle"
  | "quote"
  | "code"
  | "divider"
  | "page-link"
  | "image"
  | "file"
  | "date";

export interface SlashCommand {
  id: SlashCommandId;
  label: string;
  description: string;
  keywords: readonly string[];
  shortcut?: string;
}

export interface SlashTrigger {
  from: number;  // offset of "/"
  to: number;    // cursor offset
  query: string; // text after "/"
}

export const SLASH_COMMANDS: readonly SlashCommand[];

export function slashMenuTrigger(doc: string, cursor: number): SlashTrigger | null;
export function filterSlashCommands(query: string): SlashCommand[];
export function applySlashCommand(
  s: TextState,
  trigger: SlashTrigger,
  commandId: SlashCommandId,
  now?: Date,
): TextState;
export function toggleInlineCode(s: TextState): TextState | null;
export function toggleBlockquote(s: TextState): TextState;
export function currentBlockType(s: TextState): BlockType;
export function setBlockType(s: TextState, type: BlockType): TextState;
```
Exact rules (see `tests/editor-polish.test.ts`):
- **`slashMenuTrigger(doc, cursor)`**:
  - Returns `null` if cursor is inside a fenced code block (```` ``` ```` / `~~~`) or inline backtick span.
  - Scans backward on the current line from `cursor` to find `/`: stops (returns `null`) if it hits whitespace or another `/` before finding `/`, or if the query after `/` exceeds 24 characters.
  - The `/` must be at column 0, preceded only by spaces/tabs from column 0, or immediately preceded by a space or tab (` ` or `\t`). (So `and/or`, `2026/12/13`, and `https://example.com` do NOT trigger the menu!)
  - Returns `{ from: slashOffset, to: cursor, query }`.
- **`filterSlashCommands(query)`**:
  - Trims & lowercases `query`. Empty query returns all `SLASH_COMMANDS` in default order.
  - Matches against `id`, `label`, `description`, and `keywords` (case-insensitively). Rank prefix matches on `id`/`label`/`keywords` ahead of substring matches.
- **`applySlashCommand(s, trigger, commandId, now = new Date())`**:
  - First removes the `/query` slice (`trigger.from..trigger.to`) and places the cursor at `trigger.from`.
  - Then applies the command:
    - `"text"`, `"h1"`, `"h2"`, `"h3"`, `"bullet"`, `"number"`, `"quote"`: applies `setBlockType` for that type (`"todo"` → `setBlockType(..., "check")`).
    - `"toggle"`: inserts `<details>\n<summary></summary>\n\n\n</details>` at the cursor (putting the cursor inside `<summary>|</summary>`).
    - `"code"`: inserts ```` ```\n\n``` ```` at the cursor (putting the cursor on the empty line between the fences).
    - `"divider"`: inserts `---\n` at the cursor (putting the cursor after `\n`).
    - `"page-link"`: inserts `[[` at the cursor (so the existing `PageLinkPicker` opens immediately!).
    - `"date"`: inserts `formatDate(now)` (`YYYY-MM-DD`) at the cursor.
    - `"image"` and `"file"`: just removes `trigger.from..trigger.to` (leaving the cursor at `trigger.from`; `Editor.tsx` then invokes the image or file picker!).
- **`toggleInlineCode(s)`**:
  - Single-line selection: wraps/unwraps with `` ` `` (matching `toggleInline` rules: empty selection inserts `` `` `` with cursor between; multi-line selection returns `null`; trims outer spaces around selected text; unwraps whether `` ` `` is just outside or just inside the selection).
- **`toggleBlockquote(s)`**:
  - For all selected non-blank lines (or the current line if empty): if all already start with `> ` (or `>`), strips the leading `> ` (or `>`); otherwise prepends `> ` to lines that don't already start with `> `, keeping selection/cursor adjusted cleanly.
- **`currentBlockType(s)`**:
  - Inspects the line at `s.from`: returns `"check"`, `"bullet"`, `"number"` (via `parseListItem`), `"h1"` / `"h2"` / `"h3"` (`/^#{1,3} /`), `"quote"` (`/^>\s?/`), or `"text"`.
- **`setBlockType(s, type)`**:
  - Turns every selected line (including empty lines, so `/h2` or `/todo` on a blank line inserts the prefix!) cleanly into `type`: strips any existing heading (`#{1,6} `), list prefix (`- `, `1. `, `- [ ] `), or quote prefix (`> `), then applies the new prefix (`""`, `# `, `## `, `### `, `- `, `1. ` / `2. ` …, `- [ ] `, or `> `). For `bullet`, `number`, and `check`, preserve existing leading indentation spaces; for `text`, `h1`, `h2`, `h3`, and `quote`, strip leading indentation so headings/quotes start at column 0. Works cleanly even when converting `- item` → `## item` or `# Title` → `- [ ] Title` or `> note` → `note`!

### 3. Floating selection bar & `/` slash menu UI (`src/ui/SelectionMenu.tsx`, `src/ui/SlashMenu.tsx`, `src/ui/Editor.tsx`, `src/ui/App.css`)
- **`SelectionMenu.tsx` (desktop / non-Android only):**
  - Shown when the editor is focused, has a non-empty selection (`from !== to`), and no other popup (`PageLinkPicker`, `SlashMenu`, `LinkForm`, `PageLinkForm`, `LinkPopup`, `PageLinkPopup`, `ToggleMenu`) is open.
  - Positioned cleanly centered above the selection's start/bounding rect (falling back below if near the top of the viewport, clamped inside viewport edges).
  - Compact single-row pill:
    - **Turn into ▾** button showing the current block type (`Text`, `H1`, `H2`, `H3`, `Bullet`, `Numbered`, `To-do`, `Quote`); clicking opens a small dropdown with `Text`, `Heading 1`, `Heading 2`, `Heading 3`, `To-do list`, `Bullet list`, `Numbered list`, `Quote`, and `Toggle block` (calls `runWrapInToggle`).
    - Divider + compact inline buttons: **`B`** (bold), ***`I`*** (italic), ~~`S`~~ (strikethrough), `` `<>` `` (inline code), and **Link** (calls `openLinkFormForSelection`). Disable inline buttons when selection spans multiple lines.
  - All buttons use `onMouseDown={(e) => e.preventDefault()}` so clicking never steals focus or collapses the selection.
  - Dismisses on `Escape`, selection collapse, or click outside.
- **`SlashMenu.tsx` (desktop + Android):**
  - Modeled directly on `PageLinkPicker.tsx` (same clean popup card, viewport clamping, `role="listbox"`, `aria-selected`, scroll-into-view).
  - Opens automatically when `slashMenuTrigger(doc, cursor)` is non-null (unless dismissed for that exact trigger via `Escape`, matching `PageLinkPicker`'s `dismissedTriggerKeyRef` pattern).
  - Keyboard: `ArrowDown` / `ArrowUp` move highlight, `Enter` or `Tab` applies the highlighted command, `Escape` closes without modifying text.
  - Picking `"image"` removes `/...` and triggers `pickImageFiles()` → `insertImageFiles`; picking `"file"` removes `/...` and triggers `pickAttachmentFiles()` → `attachFiles`; picking `"page-link"` inserts `[[` so `PageLinkPicker` opens automatically.

### 4. Notion importer polish (`src/core/notion-import.ts`)
- **Markdown `<aside>` callouts:** In `convertNotionMarkdown`, outside fenced code blocks, convert Notion's `<aside>...</aside>` blocks (both multi-line `<aside>\n💡 Text\n</aside>` and single-line `<aside>Text</aside>`) into `> ` blockquote lines, still rewriting any links/images inside them.
- **Attached `.zip` files in subfolders:** In `extractZipEntries`, only recursively unpack a `.zip` entry when it sits at the top level of the archive (`!norm.path.includes("/")` and `depth < MAX_NESTED_ZIP_DEPTH`) — never unpack `.zip` files inside subfolders. Furthermore, if unpacking a top-level nested `.zip` throws or yields zero `.html`/`.htm`/`.md`/`.zip` files, fall back to keeping that `.zip` in `entries` as a normal file instead of aborting the import.

## Screenshots
Save in `tasks/screenshots/050/` (using synthetic test notes only):
1. Desktop: checkbox list showing clean `☐` / `☑` checkboxes with NO leading `- ` (including nested checkboxes and a numbered `1. ☐` item if shown).
2. Desktop: text selected in the editor showing the floating **SelectionMenu** (including the **Turn into ▾** dropdown open in either this or an additional shot).
3. Desktop: typing `/to` in the editor showing the **`/` SlashMenu** filtered to `To-do list` and `Toggle block`.
4. Mobile / narrow (~390px): **`/` SlashMenu** open cleanly inside the narrow viewport with no overflow.

## Tests
- `tests/editor-polish.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`tests/checkboxes.test.ts`, `tests/format.test.ts`, `tests/notion-import.test.ts`, etc.), TypeScript, and Cargo tests must still pass.

## Out of scope
- Text color / background highlight picker (keep the text menu lightweight and plain-Markdown).
- Drag-handle block reordering in the gutter.
- Release builds (we'll build after merging & verifying).

## Done when
- [x] Bullet checkboxes render cleanly without leading `- `, and clicking checkboxes still toggles properly (`checkboxWidgetRange` tested).
- [x] `src/editor/text-menu.ts`, `src/ui/SelectionMenu.tsx`, and `src/ui/SlashMenu.tsx` implemented and wired in `Editor.tsx`.
- [x] `<aside>` callout conversion and attached `.zip` handling implemented in `src/core/notion-import.ts`.
- [x] Screenshots saved in `tasks/screenshots/050/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
