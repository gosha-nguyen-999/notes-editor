# Task 007: Editor with autosave

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Replace the read-only page text with a CodeMirror 6 editor, and save changes automatically about 500 ms after typing stops, so nothing is lost. This is the plain editor only. Lists, checkboxes, toggles, links and markdown styling come in later tasks. Task 006 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Editing" (first bullet: autosave), "Non-functional" (performance targets); section 3, "Editor", "Platform-layer rule".
- `src/ui/theme.css`, `src/ui/PageView.tsx`, `src/ui/App.tsx`.

## Core logic: `src/core/autosave.ts`
Pure TypeScript, no DOM or Tauri. The tests rely on these exact names:
```ts
export const AUTOSAVE_DELAY_MS = 500;

export interface AutosaverOptions {
  save(path: string, text: string): Promise<void>;
  delayMs?: number;                              // default AUTOSAVE_DELAY_MS
  onError?(path: string, err: unknown): void;
}

export class Autosaver {
  constructor(options: AutosaverOptions);
  /** The page's text changed. Saves after `delayMs` with no further change. */
  change(path: string, text: string): void;
  /** Saves all unsaved text now and waits for every save in progress. Never throws. */
  flush(): Promise<void>;
  /** True while any page has unsaved text: waiting, saving, or after a failed save. */
  hasPending(): boolean;
}
```
Rules:
- Each change restarts the wait. Only the latest text is saved.
- A change to a different page saves the previous page straight away.
- Never two saves of the same page at once: wait for the running save, then save the latest text if it changed meanwhile.
- A failed save keeps the text as unsaved and calls `onError`. It's tried again on the next change of that page or the next `flush`.

## Editor
- One CodeMirror `EditorView` in the page area, below the breadcrumb, in place of the `<pre>`. Opening another page gives it a new `EditorState` with that page's text (so undo history is per page and doesn't cross pages).
- Extensions: `history()`, `drawSelection()`, `keymap.of([...defaultKeymap, ...historyKeymap])`, `markdown()`, `syntaxHighlighting(defaultHighlightStyle)`, `EditorView.lineWrapping`. Nothing else for now.
- Look: `--font-ui`, `--text-size`, `--line-height`, `--text`; the page padding stays `--space-6`. No line numbers, no gutter, no active-line highlight, no focus outline on the editor. The editor fills the page area's height and scrolls on its own.
- Clicking a page in the tree opens it with the cursor at the start; the editor doesn't take focus by itself on Android (so the keyboard doesn't pop up), but does on Windows.
- Every document change calls `autosaver.change(path, text)`. `save` is `PageStore.write`.

## When to flush (save right away)
- Before opening another page (`await autosaver.flush()`, then load the new page).
- When the window loses focus, and when the page becomes hidden (`visibilitychange` to `hidden`, which is also what happens when you leave the app on Android).
- Before the Windows window closes: add `onAppClosing(handler: () => Promise<void>)` to `src/platform/`, using Tauri's `getCurrentWindow().onCloseRequested`. Flush in the handler, then let the window close. If a permission is needed, add only the exact one (e.g. `core:window:allow-destroy`) to the capability file and say so in the pull request.

## Reload on focus (change from task 006)
When the window gets focus again:
- If the open page has unsaved text, keep the editor as it is (don't reload that page). Reload only the tree.
- Otherwise reload the tree and, if the file's text differs from the editor, replace the editor's text, keeping the cursor at the same position (or the end, if the text is now shorter).

## Saving status and errors
- No "Saved" indicator; the sync status comes later.
- If a save fails, show one line above the editor in `--error`: "Couldn't save this page. Your text is kept and will be saved again." Hide it after the next successful save. Log the error without the note's text.

## Where
- `src/core/autosave.ts`.
- `src/ui/`: an `Editor.tsx` component (or similar) and changes to `PageView.tsx` / `App.tsx`.
- `src/platform/index.ts`: `onAppClosing`.

## Screenshots and checks
Use the sample tree from task 006, never real notes.
- Windows: `windows-editor.png`: Week 2 open, with a line added by typing.
- Windows check, no screenshot: type in a page, wait one second, close the app, open it again, open the page: the text is there. Then type and immediately close the window: the text is there too.
- Windows check: type a 500-line page (paste is fine) and say in the pull request whether typing feels instant.
- Android emulator: `android-editor.png`: a page open with the keyboard showing, text visible above the keyboard. Type, switch to the home screen, reopen the app and the page: the text is there.

## Tests
- `tests/autosave.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Lists, Tab indenting, checkboxes, markdown styling beyond the default highlight, folding, toggles, links, paste conversion, find and replace, the Android toolbar.
- Sync, the "Saved" indicator, reopening the last page on start.
- Create / rename / move / delete pages (task 008).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks above done and described in the pull request; screenshots in `tasks/screenshots/007/`.
- [x] No new dependencies (the CodeMirror packages are already installed).
- [x] Pull request opened with the description from `AGENTS.md`.
