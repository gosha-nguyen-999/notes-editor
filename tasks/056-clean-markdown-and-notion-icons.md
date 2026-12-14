# Task 056: Jump-free hidden Markdown markers, fix `\t`-indented bold/lists (`IndentedCode`), and strip Notion icon images from `[[Page links]]`

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Make notes read cleanly like Notion with zero raw Markdown clutter, and fix two real bugs spotted in imported notes:
1. **Disable legacy `IndentedCode` in `src/editor/md-style.ts`:** in CommonMark, any line starting with `\t` (or 4 spaces) after a non-list line gets hijacked as an indented `CodeBlock`, which turns off `**bold**`, links, and checkboxes on `\t`-indented lists. Removing `IndentedCode` from `markdownExtension()` fixes `\t`-indented formatting everywhere while keeping fenced ```` ``` ```` code blocks working normally.
2. **Jump-free hidden Markdown markers (`src/editor/md-style.ts`):** always hide `**`, `__`, `*`, `_` (bold/italic), `~~` (strikethrough), `` ` `` (inline code only, NOT fenced ```` ``` ````), and `# `..`###### ` (ATX heading markers including their trailing space) — never popping them back in on cursor entry. Users edit text directly and toggle styles via shortcuts (`Ctrl+B`, `Ctrl+I`, etc.) or SelectionMenu.
3. **Strip Notion icon images from `[[Page links]]` (`src/core/notion-import.ts`):** strip inline `![...](...)` icon images (such as `https://app.notion.com/icons/activity_lightgray.svg`) from page-link labels in both HTML and Markdown Notion imports, and omit `|label` when the cleaned label matches the target page's title.

## Read first
- `src/editor/md-style.ts` and `tests/md-style.test.ts` (keep `markdownStyles(state)` returning the exact same `{ lines, marks }` contract so all v1 tests stay green!).
- `src/core/notion-import.ts` (HTML `<a>` link conversion and Markdown `[label](target)` → `[[Page link]]` conversion) and `tests/notion-import.test.ts`.

## Steps

### 1. Disable legacy `IndentedCode` & hide Markdown markers jump-free (`src/editor/md-style.ts`)
- In `markdownExtension()`:
  - Pass `extensions: [{ remove: ["IndentedCode"] }]` to `markdown({ base: markdownLanguage, extensions: [{ remove: ["IndentedCode"] }] })` so `\t`-indented lists/text are never hijacked as indented code blocks, while fenced ```` ``` ```` code blocks continue to work normally.
- Keep `markdownStyles(state)` returning the exact same `{ lines, marks }` shape (`tests/md-style.test.ts` must stay 100% green).
- Export a pure helper (tested by `tests/clean-markdown-and-notion-icons.test.ts`):
  ```ts
  export interface HiddenRange {
    from: number;
    to: number;
  }

  export function hiddenMarkerRanges(state: EditorState): HiddenRange[];
  ```
  - Walks the syntax tree (`ensureSyntaxTree(state, doc.length, 5000) ?? syntaxTree(state)`) and collects sorted, non-overlapping ranges to hide with `Decoration.replace({})` regardless of cursor position:
    - `EmphasisMark` (`**`, `__`, `*`, `_`): hide `node.from..node.to`.
    - `StrikethroughMark` (`~~`): hide `node.from..node.to`.
    - `CodeMark` **only when `node.node.parent?.name === "InlineCode"`**: hide `node.from..node.to` (do NOT hide `CodeMark` on `FencedCode`!).
    - `HeaderMark` (`#`..`######` on ATX headings): hide `node.from..end`, where `end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to` so `# Title` renders flush left as `Title` with no stray leading space.
- Update `buildVisibleDecorations(view)` in `markdownStylePlugin()` to:
  - Emit `Decoration.replace({})` for every visible hidden marker range (instead of `md-symbol` mark on those hidden markers), while still emitting `md-strong`, `md-em`, `md-strike`, `md-code`, `md-h1`..`md-h3`, `md-quote`, `md-hr`, `md-codeblock`, and `md-symbol` for remaining non-hidden marks (like `FencedCode` `CodeMark`/`CodeInfo` and `QuoteMark`).
  - Provide `EditorView.atomicRanges` for the hidden marker ranges so Left/Right arrow navigation moves cleanly across formatted text without getting stuck on invisible markers.

### 2. Strip Notion icon images from `[[Page links]]` (`src/core/notion-import.ts`)
- Add a small helper `cleanPageLinkLabel(rawLabel: string): string`:
  - Removes any inline Markdown image syntax (`!\[[^\]]*\]\([^)]*\)`), collapses extra whitespace, and trims.
- Use `cleanPageLinkLabel` whenever emitting a `[[target]]` or `[[target|label]]` page link in both HTML and Markdown Notion importers:
  - If the cleaned label is empty OR equals the target page's title (`splitPath(target).name`), emit `[[${target}]]` (no `|label`).
  - Otherwise emit `[[${target}|${cleanedLabel}]]`.
- In HTML `renderInline`, also skip decorative Notion icon `<img>` elements inside `<a>` links (`hasClass(node, "icon")` or `src` starting with `https://app.notion.com/icons/` / `https://www.notion.so/icons/`).

## Screenshots
Save in `tasks/screenshots/056/` (using synthetic test notes only):
1. Desktop: note containing `# Heading`, `## Subheading`, `**bold**`, `*italic*`, `~~strikethrough~~`, `` `inline code` ``, a `\t`-indented list with `- **Problem**` and `- **Options explored**` (even after a non-list line), and a fenced code block — showing clean rendered formatting with zero raw `**` / `*` / `~~` / `` ` `` / `# ` clutter while the fenced code block still renders as code.

## Tests
- `tests/clean-markdown-and-notion-icons.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`tests/md-style.test.ts`, `tests/checkboxes.test.ts`, `tests/links.test.ts`, `tests/notion-import.test.ts`, etc.), TypeScript, and Cargo tests must still pass.

## Out of scope
- Hiding blockquote `> ` or list `- ` markers (only bold, italic, strikethrough, inline code, and `# ` headings here).
- Retroactively rewriting already-imported notes on disk.
- Release builds.

## Done when
- [x] Legacy `IndentedCode` removed from `markdownExtension()` so `\t`-indented lists always format bold/links/checkboxes properly.
- [x] `hiddenMarkerRanges` exported from `src/editor/md-style.ts` and `markdownStylePlugin()` hides `**`, `*`, `~~`, inline `` ` ``, and `# ` jump-free with `atomicRanges`.
- [x] Notion importer strips icon `![](...)` images from `[[Page link]]` labels in both HTML and Markdown exports.
- [x] Screenshot saved in `tasks/screenshots/056/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
