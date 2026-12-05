# Task 023: Paste formatted text as markdown

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Pasting formatted text (from a browser, Google Docs, Word, Outlook) gives markdown: headings, lists, checkboxes, bold, italic, strikethrough, links, code, quotes. Ctrl+Shift+V pastes plain text. Task 022 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Paste**), "Shortcuts" (Paste as plain text: Ctrl+Shift+V), "Security" (no HTML is kept; only `<details>`/`<summary>` are ever treated as HTML).
- `src/editor/links.ts` (`pasteUrl` keeps priority), `src/editor/list-keymap.ts` (dispatch helpers).

## Core logic: `src/editor/paste-html.ts`
Pure TypeScript, no DOM, so it can be tested in Node. The tests rely on these exact names:
```ts
export type HtmlNode =
  | { type: "text"; text: string }
  | { type: "element"; tag: string; attrs: Record<string, string>; children: HtmlNode[] }; // tag lower case
/** Markdown for the pasted nodes, trimmed; never more than one blank line in a row. See the tests for the rules:
 *  inline styles from tags or from style="font-weight / font-style / text-decoration" (Google Docs),
 *  marks never wrap the spaces at their edges, markdown characters in text (\ * ` [ ]) are escaped,
 *  only http(s) and mailto links stay links, <br> is a new line, blocks are separated by a blank line,
 *  nested lists indent by 2 spaces, checkbox items become "- [x]" / "- [ ]", tables become "a | b" lines,
 *  script/style/img/svg are dropped. */
export function htmlToMarkdown(nodes: HtmlNode[]): string;
```

## In the editor
- A small adapter (outside the pure file) turns the clipboard's `text/html` into `HtmlNode[]` with `DOMParser` (`new DOMParser().parseFromString(html, "text/html").body.childNodes`); comments are skipped. Nothing from the HTML is ever put into the page's DOM.
- **Ctrl+V / normal paste** (CodeMirror `paste` DOM event handler, highest precedence):
  1. Plain text that is a URL over a selection → `pasteUrl` (task 022).
  2. `text/html` present, and the result of `htmlToMarkdown` is not empty → insert that markdown in place of the selection, as one undo step, cursor after it.
  3. Otherwise CodeMirror's normal plain-text paste.
- When the HTML came from this app itself (CodeMirror puts plain text only, so this is just the normal path) nothing special is needed; check that copying a part of a page and pasting it back gives the same text.
- **Ctrl+Shift+V** (`event.code` `KeyV`): plain text only. On Windows read the clipboard text (Clipboard API, or Tauri's clipboard plugin if the API is blocked; adding `tauri-plugin-clipboard-manager` is allowed only if needed), insert it as one change. On Android the system menu's "Paste as plain text" already does this; nothing extra.
- The pasted text goes in as is: no extra list continuation or re-indenting by the list keys (task 016).

## Screenshots
- Windows: `windows-paste-before.png` (the source: a web page or Google Doc with a heading, a nested list, bold/italic text and a link, selected) and `windows-paste-after.png` (the result in the app).
- Check, no screenshot: the same content pasted with Ctrl+Shift+V gives plain text; pasting from Word or Outlook (if available) gives sensible markdown; copying part of a page in the app and pasting it back is unchanged.
- Android emulator: paste formatted text from Chrome into a page and say what came out.

## Tests
- `tests/paste-html.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Images in pasted content (V2), keeping colours or fonts, real markdown tables.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/023/` and the checks described in the pull request.
- [x] No new dependencies except `tauri-plugin-clipboard-manager` if needed.
- [x] Pull request opened with the description from `AGENTS.md`.
