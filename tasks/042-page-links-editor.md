# Task 042: `[[Page links]]` in the editor and formatted copy

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Complete V2 feature 2 by wiring `[[Page links]]` into the editor and formatted copy: show `[[Work/Week 2]]` as `Week 2` (or its custom `|label`) when the cursor is outside, open an inline page picker when typing `[[`, show **Open** (or **Create page**) · **Edit** · **Remove link** on click/tap (with `Ctrl+click` opening directly), and render `[[…]]` cleanly in **Copy as formatted text**. Task 041 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", feature 2 (and the 7 Dec change-log entry on page links).
- `src/core/page-links.ts`, `src/core/switcher.ts`, `src/core/fold.ts`.
- `src/editor/links-extension.ts` (`ShortUrlWidget`, click/touch/Ctrl+click handling, `runApplyLink`), `src/editor/copy-formatted.ts`, `src/ui/LinkPopup.tsx`, `src/ui/LinkForm.tsx`, `src/ui/Editor.tsx`, `src/ui/App.tsx`.

## Core logic

Pure TypeScript in `src/editor/page-links-editor.ts` (no DOM, runs in Node tests). The tests rely on these exact names:
```ts
import type { PageLink } from "../core/page-links";
import type { TreeNode } from "../core/pages";
import type { TextState } from "./lists";

export interface PageLinkTrigger {
  from: number;   // index of the opening "[["
  to: number;     // cursor offset
  query: string;  // text between "[[" and cursor
}

export interface PagePickerItem {
  path: string;
  name: string;
  parentLabel: string; // parent segments joined with " › ", "" for top-level
}

/** The PageLink covering `pos` (edges included), or null. */
export function pageLinkAt(links: PageLink[], pos: number): PageLink | null;

/** Matches `target` against `tree` (NFC, segment-by-segment case-insensitively).
 *  Returns the canonical existing page path (e.g. "Work/Week 2"), or null if missing. */
export function resolvePageTarget(tree: TreeNode[], target: string): string | null;

/** Active `[[query` autocomplete trigger right before `cursor`, or null.
 *  Returns null inside fenced code or inline backtick spans, for `\[[` escapes or `![[` embeds,
 *  or if `[`, `]`, `|` or a newline appears between `[[` and `cursor`. */
export function pageLinkTrigger(doc: string, cursor: number): PageLinkTrigger | null;

/** Pages matching `query` (accent-insensitive via foldText / matchesQuery), excluding `current` if given.
 *  Blank query: recent existing pages first, then remaining pages in tree order.
 *  Non-blank query: same 3-group ranking as switcherResults (name starts with query, name contains all words,
 *  full label contains all words; within each group: recent first, then tree order). At most `limit` (default 20). */
export function pagePickerResults(
  tree: TreeNode[],
  query: string,
  recent?: string[],
  current?: string | null,
  limit?: number,
): PagePickerItem[];

/** Replaces `trigger.from..trigger.to` (also consuming an immediate `]]` right after `trigger.to` if present)
 *  with `[[targetPath]]`, putting the cursor right after `]]`. */
export function applyPageLinkPick(
  s: TextState,
  trigger: PageLinkTrigger,
  targetPath: string,
): TextState;

/** Replaces `existing` with `formatPageLink(target, label)`, cursor right after `]]`. */
export function applyPageLinkEdit(
  s: TextState,
  existing: PageLink,
  target: string,
  label: string | null,
): TextState;

/** Replaces `existing` with `unwrapPageLink(existing)`, cursor at the end of the unwrapped text. */
export function removePageLink(s: TextState, existing: PageLink): TextState;
```

Formatted copy update in `src/editor/copy-formatted.ts`:
- Inside `markdownToFormatted`, render valid `[[target]]` and `[[target|label]]` links as their `displayText` (HTML-escaped in `html`, plain in `text`) wherever inline markdown is rendered (paragraphs, headings, list items, checkboxes, blockquotes, toggle titles and bodies).
- Keep `[[…]]` literal inside fenced/indented code blocks and inline backtick code spans, and leave `\[[…]]` escapes and `![[…]]` embeds alone.

## In the editor and UI
- **Display (`src/editor/page-links-extension.ts`):**
  - When the cursor/selection is **outside** a `PageLink` (`sel.to < link.from || sel.from > link.to`), replace `link.from..link.to` with an inline widget showing `link.displayText` (short page name like `Week 2`, or custom `|label`), styled `--accent` with underline on hover (`title={link.target}`). When `resolvePageTarget(tree, link.target)` is `null`, style it as a missing link (muted colour or dashed underline) so broken/not-yet-created links stand out.
  - When the cursor moves **inside** `link.from..link.to`, show the raw `[[Work/Week 2]]` so the user can edit it directly, with `[[`, `]]` (and `target|` when a label is set) dimmed with `.md-symbol`.
- **Click / tap and `Ctrl+click`:**
  - **`Ctrl+click`** (or `Cmd+click` on Mac): opens the resolved page immediately; if missing, creates the page (creating any missing parent segments along `link.target` first) and opens it.
  - **Normal click / tap** (without dragging, and on phone without opening the soft keyboard, matching `links-extension.ts`): opens a compact popup under the link (same style as `LinkPopup.tsx`):
    - Existing target: **Open** · **Edit** · **Remove link**, with the path (`Work › Week 2`) in `--text-muted` below.
    - Missing target: **Create page** · **Edit** · **Remove link**, with `Work › New page (missing)` in `--text-muted` below.
  - **Edit** opens a compact form under the link (same style as `LinkForm.tsx`) with **Page** (target path, with matching suggestions as you type) and **Label (optional)** fields, OK / Cancel (`Enter` = OK, `Esc` = Cancel). Submitting calls `applyPageLinkEdit` in one undo step.
  - **Remove link** calls `removePageLink` in one undo step.
- **Typing `[[` inline page picker:**
  - When the cursor is collapsed and `pageLinkTrigger(doc, cursor)` matches, show a small floating picker under the `[[` listing `pagePickerResults(tree, trigger.query, recent, openPath)` (each row showing page `name` and muted `parentLabel`).
  - `↑` / `↓` move the highlight, `Enter` / `Tab` or clicking a row calls `applyPageLinkPick` (one undo step) and closes the picker, `Esc` or clicking outside dismisses it.
  - When no pages match, show `"No matching pages."` in `--text-muted`.
- **Creating missing pages:** `await flushBeforeAction()` first; walk segments of `link.target` from the root, resolving existing segments case-insensitively and calling `store.createPage(parent, seg)` for missing ones; reload the tree, expand to the new page, open it, and call `notifyStructuralChange()`. Show `pageErrorMessage(err)` if a segment name is invalid.

## Screenshots
Sample tree from task 006 only.
- Windows:
  - `windows-page-link.png` (a page containing `[[Work/Week 2]]`, `[[Work/Week 2|Sprint]]`, and a missing `[[Work/Next week]]`, showing short display labels with the cursor outside);
  - `windows-page-link-popup.png` (click popup on `[[Work/Week 2]]` showing **Open · Edit · Remove link**);
  - `windows-page-link-picker.png` (typing `[[we` showing the inline autocomplete picker);
  - `windows-page-link-missing.png` (click popup on `[[Work/Next week]]` showing **Create page · Edit · Remove link**).
- Android emulator: `android-page-link-popup.png` (tapping a `[[Page link]]` showing the popup without opening the keyboard).
- Check, no screenshot: `Ctrl+click` on `[[Work/Week 2]]` jumps straight to `Work/Week 2`; clicking **Remove link** unwraps `[[Work/Week 2]]` to `Week 2`; copying the page with **Copy as formatted text** pastes `Week 2` and `Sprint` without `[[` or `]]`.

## Tests
- `tests/page-links-editor.test.ts`. Make it pass. Don't edit it.
- All other tests (including `tests/copy-formatted.test.ts`, `tests/page-links.test.ts`, and `tests/links.test.ts`) must still pass.

## Out of scope
- Backlinks panel ("Pages linking here"), graph view, heading anchors (`[[Page#Heading]]`).
- Adding a page picker inside `Ctrl+K`.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/042/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
