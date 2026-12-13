# Task 047: V2 polish and release builds (0.2.0)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The final V2 task:
- fix every item in the **Later** polish list in `tasks/ROADMAP.md`;
- bump the version to `0.2.0`;
- produce the V2 release builds: an unsigned Windows NSIS installer and a signed Android release APK (`aarch64`).

Task 046 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2 ("V2"), section 3 ("Builds", "Distribution").
- `tasks/038-polish-release.md` (reference for how v1 release builds were checked and packaged).
- `tasks/ROADMAP.md`: the **Later** polish list.
- `src/core/pages.ts` (`readMany`), `src-tauri/src/notes_fs.rs` (`read_many_text`), `src-tauri/src/lib.rs` (clipboard commands), `src/platform/index.ts` (`copyText`), `src/editor/copy-formatted.ts` (`renderList`), `src/ui/App.tsx` (`runDuplicate`), `src/ui/App.css` (`.welcome-options`, `.dialog-actions`).

## 1. Polish (the "Later" list from `tasks/ROADMAP.md`)
Fix all 7 items:
1. **`PageStore.readMany` (`src/core/pages.ts`):** in the `this.fs.readManyText` batch path, skip missing pages instead of inserting empty strings (`if (text !== undefined) out.set(paths[i], text);`), matching the non-batch fallback path.
2. **`read_many_text` (`src-tauri/src/notes_fs.rs`):** if any worker thread panics during `h.join()`, return `Err(...)` instead of silently dropping its chunk via `.filter_map(|h| h.join().ok())`.
3. **Phone welcome screen (`src/ui/App.css`):** add comfortable vertical spacing between the subtitle and the first option card (`.welcome-options`) on narrow/phone viewports.
4. **`runDuplicate` (`src/ui/App.tsx`):** if `store.duplicate(...)` throws a `PageError` with `code === "not-found"` (for example, a file removed outside the app before the tree refreshed), reload `store.listTree()` and update `tree` alongside showing the error so any stale sidebar row disappears.
5. **`renderList` (`src/editor/copy-formatted.ts`):** when a list item's own text (`ownText`) spans multiple lines (e.g. a soft/hard line break, lazy continuation line, or multiple paragraphs inside the same list item), indent every continuation line after the first in plain-text output (`text`) by `" ".repeat(prefix.length + 1)` (after stripping leading `[ \t]+` source indentation on continuation lines) so it aligns cleanly under the item's first text character (e.g. 2 spaces for `- `, 3 spaces for `1. `, 6 spaces for `- [ ] `, plus any nested `indent`).
6. **Phone duplicate dialog (`src/ui/App.css`):** set `align-items: stretch` on `.dialog-actions` so wrapped action buttons (`This page only`, `With N sub-pages`, `Cancel`) have matching height on narrow screens.
7. **`copyText` (`src/platform/index.ts` + `src-tauri/src/lib.rs`):** add and register `#[tauri::command] async fn write_clipboard_text(app: AppHandle, text: String) -> Result<(), String>` using `app.clipboard().write_text(text)`, and try it first in `copyText(text)` (falling back to `navigator.clipboard.writeText` and `execCommand("copy")`), just like `copyFormatted` tries `write_clipboard_html`, so plain-text copies don't depend on WebView focus/user activation.

## 2. Version bump & release builds (`0.2.0`)
- **Version:** bump from `0.1.0` to **`0.2.0`** in all three files:
  - `package.json`
  - `src-tauri/tauri.conf.json`
  - `src-tauri/Cargo.toml`
  (Verified by `tests/release.test.ts` and `tests/release-v2.test.ts`.)
- **Windows release installer:**
  - Build with `npm run tauri build` (NSIS installer, unsigned).
  - Verify the installer builds cleanly, note the exact output path and file size (target: under 100 MB), and do a quick smoke check of V2 features (duplicate page, copy formatted text, `[[Page links]]`, page history dialog, inline image + attachment chip).
- **Android release APK (`aarch64`):**
  - Build with `npm run tauri android build -- --apk --target aarch64` using the existing release keystore configured in `src-tauri/gen/android/keystore.properties` (never commit the keystore or `keystore.properties`!).
  - Note the exact APK path and file size (target: under 100 MB).
- **Do not publish a GitHub Release.** Put the build file paths, sizes, and smoke-check results in a short table in the pull request description.

## Screenshots
Sample tree + small fixture assets only (never a real notes repo or token).
- `tasks/screenshots/047/`:
  - `android-welcome-spacing.png` (phone welcome screen showing spacing between subtitle and first option card);
  - `android-duplicate-dialog.png` (phone duplicate dialog showing equal-height buttons in `.dialog-actions`);
  - `windows-v2-smoke.png` (Windows app running `0.2.0` showing V2 features working cleanly).

## Tests
- `tests/release-v2.test.ts` and `tests/release.test.ts`. Make both pass. Don't edit them.
- All other Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- V3 features (Google Drive, web version, Notion importer).
- Windows code signing, Play Store publishing, auto-update, or publishing a GitHub Release.

## Done when
- [x] All 7 "Later" polish items fixed.
- [x] Version bumped to `0.2.0` across `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`.
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Windows NSIS installer and signed Android `aarch64` release APK built, with paths and sizes in the PR description.
- [x] Screenshots in `tasks/screenshots/047/`.
- [x] No keystore, passwords, or secrets in `git log -p`.
- [x] No new dependencies (neither npm nor Cargo).
- [x] Pull request opened with the description from `AGENTS.md`.
