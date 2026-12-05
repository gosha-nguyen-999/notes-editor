# Task 015: Markdown styling with dimmed symbols

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The editor shows markdown styled: headings larger, bold bold, italic italic, strikethrough struck, code in the mono font, quotes and dividers set apart, with the markdown symbols (`#`, `**`, `` ` ``, `>`…) still there but dimmed. The file is unchanged. Task 014 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (styling with symbols dimmed; tables and image links stay plain text), "Toggle blocks" (later tasks), section 0 (lightweight).
- `src/ui/Editor.tsx`, `src/ui/theme.css`.

## Core logic: `src/editor/md-style.ts`
A new folder for CodeMirror pieces that can be tested without a screen. The tests rely on these exact names:
```ts
import type { Extension, EditorState } from "@codemirror/state";

export interface LineStyle { line: number; cls: string }               // line counts from 1
export interface MarkStyle { from: number; to: number; cls: string }

/** The markdown language for the editor: GFM (markdown({ base: markdownLanguage }) from @codemirror/lang-markdown), so ~~strike~~ works. */
export function markdownExtension(): Extension;

/** The styles for the whole document, from the syntax tree (use ensureSyntaxTree).
 *  lines: md-h1, md-h2, md-h3 (ATX headings; levels 4–6 use md-h3), md-quote, md-hr, md-codeblock (every line of a fenced or indented code block).
 *  marks: md-strong, md-em, md-strike, md-code (inline code) over the whole span, and md-symbol over each mark:
 *         HeaderMark, EmphasisMark, StrikethroughMark, CodeMark, CodeInfo, QuoteMark.
 *  Sorted: lines by line then cls; marks by from, then longer first, then cls. */
export function markdownStyles(state: EditorState): { lines: LineStyle[]; marks: MarkStyle[] };
```

## In the editor
- Use `markdownExtension()` instead of the current markdown setup, and a `ViewPlugin` that turns the styles for the **visible ranges** into `Decoration.line({ class })` and `Decoration.mark({ class })` (big pages must stay fast: compute only what's visible, recompute on doc change or viewport change). `markdownStyles` stays the tested reference for what gets which class; share its logic with the plugin rather than writing it twice (e.g. a function that takes a range).
- Remove `defaultHighlightStyle` if it clashes with these styles.
- CSS, in `App.css`, using `theme.css` variables (ask before adding any; you may add `--text-size-h1/h2/h3` and `--bg-code` to `theme.css`, and say so in the pull request):
  - `md-h1` 1.6×, `md-h2` 1.35×, `md-h3` 1.15× the text size, weight 600, a little space above.
  - `md-strong` 600, `md-em` italic, `md-strike` line-through in `--text-muted`.
  - `md-code` and `md-codeblock`: `--font-mono`, a light background, `--radius` on inline code.
  - `md-quote`: a 3 px `--border` bar on the left and `--text-muted` text.
  - `md-hr`: the `---` in `--text-muted`.
  - `md-symbol`: `--text-muted` at reduced opacity (about 0.6). Symbols stay visible and editable: no hiding, no zero width.
- Remove the underline seen on headings in earlier screenshots (it came from the default highlight style).
- Cursor movement, selection, undo and typing Vietnamese must behave exactly as before; the styles are only decorations.

## Screenshots
Use this sample page (add it to the sample tree as `Styles.md` for the screenshots only; don't commit it to the sample tree):
```
# Heading 1
## Heading 2
### Heading 3
Some **bold**, *italic*, ~~struck~~ and `code`.
> A quote with **bold** inside
---
    indented code
- [ ] a task
1. a number
```
- Windows: `windows-styles.png`. Android emulator: `android-styles.png`.
- Check, no screenshot: a 2,000-line page (generated, throwaway) scrolls and types without lag; say how it felt and anything you measured.

## Tests
- `tests/md-style.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- List and checkbox styling and behaviour (tasks 016, 017), links (022), toggles (020), hiding symbols, tables, images, dark mode.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/015/` and the large-page check in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
