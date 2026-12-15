# Task 057: Fix Markdown formatting & links inside `<details>` toggles (`HTMLBlock`)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Fix Markdown formatting (`**bold**`, `*italic*`, `` `code` ``), links (`https://...`, `[label](url)`), and checkboxes inside `<details>` / `<summary>` toggle blocks that have no blank line after `<summary>...</summary>` (as produced by Notion Markdown exports).

Currently, CommonMark's `HTMLBlock` rule treats `<details>` as opening a Type 6 HTML block that swallows everything until the next blank line as raw HTML, disabling all Markdown parsing inside the toggle body. Removing `"HTMLBlock"` alongside `"IndentedCode"` in `markdownExtension()` fixes all existing notes automatically with no re-import needed.

## Read first
- `src/editor/md-style.ts` (`markdownExtension`, `markdownStyles`, `hiddenMarkerRanges`) and `tests/md-style.test.ts`.
- `src/editor/links.ts` (`findLinks`) and `src/editor/checkboxes.ts` (`findCheckboxes`).
- `src/editor/toggles.ts` and `tests/toggles.test.ts` (confirm toggle parsing is unaffected).

## Steps

### 1. Disable `HTMLBlock` in `markdownExtension()` (`src/editor/md-style.ts`)
- Update `markdownExtension()` from:
  ```ts
  export function markdownExtension(): Extension {
    return markdown({
      base: markdownLanguage,
      extensions: [{ remove: ["IndentedCode"] }],
    });
  }
  ```
  to:
  ```ts
  export function markdownExtension(): Extension {
    return markdown({
      base: markdownLanguage,
      extensions: [{ remove: ["IndentedCode", "HTMLBlock"] }],
    });
  }
  ```
- Verify that:
  - `<details>\n<summary>Title</summary>\n- **Problem**\n3. **Product you're proud of**-\n1. https://example.com\n- [ ] task\n</details>` parses `**Problem**` and `**Product you're proud of**` as `md-strong` (with hidden `**` markers), parses `https://example.com` via `findLinks`, and parses `- [ ] task` via `findCheckboxes`.
  - All existing `tests/md-style.test.ts` tests (including `<details>\n<summary>Hi</summary>\n\nbody\n\n</details>`), `tests/toggles.test.ts`, `tests/links.test.ts`, `tests/checkboxes.test.ts`, and `tests/copy-formatted.test.ts` still pass unchanged.

## Screenshots
Save in `tasks/screenshots/057/` (using synthetic test notes only):
1. Desktop: an expanded `<details>` toggle block (with **no blank line** after `<summary>...</summary>`) containing `- **Problem**`, `3. **Product you're proud of**-`, a bare URL, and a checkbox — showing clean bold text (no `**`), clickable blue link, and clean checkbox inside the toggle.

## Tests
- `tests/toggle-markdown-formatting.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Changing toggle syntax or `<details>` widget behavior.
- Release builds.

## Done when
- [x] `"HTMLBlock"` removed alongside `"IndentedCode"` in `src/editor/md-style.ts` `markdownExtension()`.
- [x] Screenshot saved in `tasks/screenshots/057/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
