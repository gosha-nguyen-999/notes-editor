# Task 040: Copy page out as formatted text

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let the user copy a page to the clipboard as formatted text (`text/html` plus readable `text/plain`) so it pastes cleanly into Slack, email, Google Docs or Word. This finishes V2 feature 1. Task 039 must be merged first.

## Read first
- `docs/DECISIONS.md`:
  - section 2, "V2", feature 1;
  - section 1, "Editing" (headings, lists, checkboxes, inline styles, toggles, links) and "Repos, setup and security" (only `<details>` and `<summary>` are treated as HTML; all other HTML in a note is plain text).
- `tasks/023-paste-formatted.md` and `src/editor/paste-html.ts` (the reverse direction), `src/editor/toggles.ts` (`findToggles`), `src/editor/links.ts` (`hrefOf`, `isBlockedLink`), `src/editor/lists.ts` (`parseListItem`), `src/editor/md-style.ts` (`markdownExtension`).
- `src/platform/index.ts` (`copyText`), `src-tauri/src/lib.rs` (`tauri_plugin_clipboard_manager`), `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.

## Core logic: `src/editor/copy-formatted.ts`
Pure TypeScript, no DOM, so it runs in Node tests. Reuse `@codemirror/lang-markdown` (`markdownLanguage` / GFM), `findToggles`, `hrefOf` and `isBlockedLink`. The tests rely on these exact names:
```ts
export interface FormattedCopy {
  html: string;
  text: string;
}

/** Converts a note's markdown into safe HTML and readable plain text for the clipboard. */
export function markdownToFormatted(markdown: string): FormattedCopy;
```

Rules (see `tests/copy-formatted.test.ts` for exact cases):
- **Blank or empty input:** `{ html: "", text: "" }`. Normalise `\r\n` and `\r` to `\n` first.
- **Safety (no raw HTML pass-through):** escape `&`, `<`, `>` in text (`&amp;`, `&lt;`, `&gt;`), and `"` (`&quot;`) in attribute values. Raw HTML in a note (`<script>`, `<img>`, `<div>`, inline tags, or broken/unclosed `<details>`) becomes escaped literal text, never live HTML tags.
- **Blocks** (top-level HTML blocks joined with `"\n"`, plain-text blocks joined with `"\n\n"`):
  - **Headings** (`#`–`######`): `<h1>…</h1>` to `<h6>…</h6>` with inline marks rendered; plain text has the heading text without `#`.
  - **Paragraphs**: `<p>…</p>`. Single line breaks inside a paragraph become `<br>` in HTML and `"\n"` in plain text.
  - **Horizontal rule**: `<hr>` in HTML, `"---"` in plain text.
  - **Blockquotes**: `<blockquote>…</blockquote>` wrapping the inner blocks; in plain text, prefix each line of the inner plain text with `"> "` (or `">"` on blank lines).
  - **Fenced and indented code blocks**: `<pre><code>…</code></pre>` (escaped, without the fence lines or trailing newline); plain text is the raw code lines joined with `"\n"`.
  - **Lists**: `<ul>…</ul>` for bullet/checkbox lists, `<ol>…</ol>` (with `start="N"` when the first number isn't `1`) for numbered lists. Keep items tight (`<li>…</li>`, no `<p>` wrapper inside tight items; nested `<ul>`/`<ol>` sits inside the parent `<li>` after its inline content).
    - **Checkboxes**: unchecked `- [ ] item` → `<li>☐ item</li>` (`\u2610`), plain `"- [ ] item"`. Checked `- [x]` / `- [X]` → `<li>☑ <s>item</s></li>` (`\u2611`, striking only the item's own inline content, not nested sub-lists; empty `- [x]` → `<li>☑</li>`), plain `"- [x] item"`.
    - **Plain-text lists**: 2 spaces of indent per nesting level (`"  ".repeat(depth)`), with `"- "`, `"1. "` (counting up from the list's start), `"- [ ] "` or `"- [x] "`.
  - **Toggle blocks** (`findToggles`): copy all toggles regardless of whether they start open or closed, so hidden sections aren't lost when sharing. Each valid toggle becomes a bold paragraph `<p><strong>…</strong></p>` for its title (rendering inline markdown in `toggle.title`; omit the title block if the title is blank) followed by the rendered blocks between `summaryLine` and `closeLine` (including nested toggles).
- **Inline marks**:
  - `**bold**` / `__bold__` → `<strong>…</strong>`; `*italic*` / `_italic_` → `<em>…</em>`; `~~strike~~` → `<s>…</s>`; `` `code` `` → `<code>…</code>` (stripping backtick fences and CommonMark's single-space padding around backticks). Plain text keeps the inner text without the marks.
  - Backslash escapes (`\*`, `\[`, `\\`, etc.) unescape CommonMark ASCII punctuation before HTML-escaping.
  - **Links**: `[label](url)`, `<autolink>` and bare URLs (`https://…`, `http://…`, `www.…`). Run `href = hrefOf(url)`. If `isBlockedLink(href)` is true (`javascript:`, `data:`, `file:`, relative paths without a scheme), drop the link and output only the rendered label. Otherwise emit `<a href="…">…</a>`; in plain text, emit `href` (or `url` for bare URLs) when the plain label equals `url.trim()` or `href`, otherwise `"<label> (<href>)"`.

## Platform layer
- Add `copyFormatted(html: string, text: string): Promise<void>` in `src/platform/index.ts`.
- If both `html` and `text` are empty, call `copyText("")`.
- Otherwise write both `text/html` and `text/plain` to the system clipboard:
  - Add a small Tauri command `write_clipboard_html(html, alt_text)` in `src-tauri/src/lib.rs` using the already-installed `tauri_plugin_clipboard_manager` (`app.clipboard().write_html(html, Some(alt_text))`), which works on both Windows and Android even after async file reads.
  - If Tauri isn't available or fails, fall back in `src/platform/index.ts` to `navigator.clipboard.write([new ClipboardItem(...)])`, and then to a `document` `copy` listener with `document.execCommand("copy")` setting `text/html` and `text/plain`.

## Rules and screen spec
- Add a menu item **Copy as formatted text** right after **Duplicate** (between **Duplicate** and **Move to…**) in `src/ui/RowMenu.tsx` (both wide popup and phone bottom sheet, covering row `⋯`, right-click, page `⋯`, phone long-press, and phone page `⋯`).
- Before copying: `await flushBeforeAction()` so unsaved edits in the open page are written first, then `await store.read(path)`, convert with `markdownToFormatted`, and call `await copyFormatted(html, text)`.
- Show a brief toast with `showNoticeToast("Copied as formatted text.")`.
- On a `PageStore` error show `pageErrorMessage(err)`; on a clipboard error show `showNoticeToast("Couldn't copy to the clipboard.")`.
- No shortcut.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-menu.png` (row menu showing **Copy as formatted text** between **Duplicate** and **Move to…**) and `windows-copied.png` (after clicking **Copy as formatted text** on `Work/Week 2`, showing the `"Copied as formatted text."` toast).
- Android emulator: `android-menu.png` (long-press bottom sheet with **Copy as formatted text**).
- Check, no screenshot: copy a page containing a heading, bold/italic text, a nested checklist, a link and a closed toggle, then paste it into a rich-text editor (or browser `contenteditable` / Google Docs / email compose) and into Notepad, and describe both results in the pull request.

## Tests
- `tests/copy-formatted.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Copying only the current selection as formatted text (normal Ctrl+C stays plain markdown).
- Copying sub-pages together with the parent page.
- Tables (v1 leaves tables as plain text) and images (V2 feature 4).
- Keyboard shortcut for Copy as formatted text.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/040/` and the paste check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
