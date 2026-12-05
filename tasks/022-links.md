# Task 022: Links

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Links are easy to open, edit and copy: clicking one shows **Open · Edit · Copy**, Ctrl+click opens it, Ctrl+K inserts or edits a link, pasting a URL over selected text makes a link, and long bare URLs show shortened. Task 021 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Editing" (**Links**), "Shortcuts" (Ctrl+K; Ctrl+click moves add-a-cursor to Alt+click), "Security" (opening links).
- `src/editor/md-style.ts`, `src/editor/list-keymap.ts` (dispatch helpers), `src/platform/index.ts`, `src/ui/RowMenu.tsx` (popup style).

## Core logic: `src/editor/links.ts`
The tests rely on these exact names:
```ts
import type { EditorState } from "@codemirror/state";
import type { TextState } from "./lists";

export interface LinkInfo {
  kind: "link" | "autolink" | "bare";  // [text](url), <url>, or a bare URL found by GFM
  from: number; to: number;            // the whole link
  text: string; textFrom: number; textTo: number;
  url: string;                         // as written
  href: string;                        // what to open: www.… gets https://
}
export function findLinks(state: EditorState): LinkInfo[];   // from the syntax tree; skips reference links and code
export function linkAt(links: LinkInfo[], pos: number): LinkInfo | null;  // edges included
export const MAX_URL_SHOWN = 50;
export function shortenUrl(url: string): string;             // see the tests: "example.com/some…"
export function hrefOf(url: string): string;
export function isWebUrl(href: string): boolean;             // http / https
export function looksLikeUrl(text: string): boolean;         // one URL, nothing else (trimmed)
export function makeLink(text: string, url: string): string; // escapes; empty text → the URL
/** Replace `existing` (if given) or the selection with the link; cursor after it. */
export function applyLink(s: TextState, existing: LinkInfo | null, text: string, url: string): TextState;
/** URL pasted over selected text on one line (that isn't itself a URL) → a link; else null. */
export function pasteUrl(s: TextState, pasted: string): TextState | null;
```

## Platform
- Add `openExternal(href: string): Promise<void>` to `src/platform/index.ts`. Web links open in the default browser; other schemes (`slack://`, `mailto:`) go to the system, which picks the app. Use Tauri's opener plugin if it is already available; adding `tauri-plugin-opener` (and its JS package) is allowed for this task, nothing else. Never open `file:`, `javascript:` or `data:` links: show "This kind of link can't be opened." instead.

## In the editor
- Link text (`textFrom`–`textTo`) styled `--accent` with an underline on hover; for `[text](url)` the `(url)` part is dimmed like other symbols (task 015). A bare URL longer than `MAX_URL_SHOWN` shows `shortenUrl(url)` (a replace decoration that shows the full text again when the cursor is inside it); the file keeps the full URL.
- **Click** on a link: a small popup under it with **Open · Edit · Copy** (and the shortened href in `--text-muted`). Esc or a click elsewhere closes it. On the phone a tap does the same, without opening the keyboard.
- **Ctrl+click** opens directly. CodeMirror's Ctrl+click add-cursor moves to Alt+click.
- **Copy** copies the href (clipboard API through the platform layer if needed).
- **Edit** and **Ctrl+K** open a small form under the cursor: Text and URL fields, OK / Cancel; Enter = OK, Esc = Cancel. Ctrl+K on a link edits it; on a selection, Text starts with the selection; otherwise both start empty. The URL field has focus when Text is already filled. OK calls `applyLink` (one undo step). An empty URL disables OK.
- **Paste**: plain-text paste of a URL over a selection calls `pasteUrl`; otherwise paste as normal.

## Screenshots
- Windows: `windows-link-popup.png` (popup on a link), `windows-link-form.png` (Ctrl+K form), `windows-long-url.png` (a shortened bare URL).
- Android emulator: `android-link-popup.png`.
- Check, no screenshot: Open on an https link opens the browser; a `mailto:` link opens the mail app (or the system's chooser); a `file:` link shows the message.

## Tests
- `tests/links.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Links between pages (`[[Page]]`, V2), link previews, paste of formatted text (task 023).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/022/` and the checks described in the pull request.
- [x] No new dependencies except `tauri-plugin-opener` if needed.
- [x] Pull request opened with the description from `AGENTS.md`.
