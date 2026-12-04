# Task 001: Stage 0 gate test app

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build a throwaway one-screen Tauri 2 app with CodeMirror 6, for Windows and Android. The user runs it on their PC and phone to decide whether Tauri is good enough to continue (`docs/DECISIONS.md`, section 4, stage 0). Nothing here is kept for the real app, so keep it simple and quick. The results matter, not the code.

## Read first
- `docs/DECISIONS.md`: section 3 (Agreed) and section 4 (stage 0 and its 10 checks).
- `AGENTS.md`.

## Where
Everything goes in `spike/`, a self-contained Tauri project. Don't create `src/` or `tests/` at the repo root. The platform-layer rule doesn't apply to this throwaway app.

## Allowed dependencies
- The official `create-tauri-app` React + TypeScript template (Vite).
- CodeMirror 6: `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-markdown`.
- Official Tauri plugins: `fs`, `notification`.
- One plugin for secure token storage that works on **both** Windows (Credential Manager) and Android (Keystore). Choose one that is maintained, and say why in the pull request. If none covers both, you may use two (one per platform). Ask before using anything else.

GitHub calls use the web view's normal `fetch` (the GitHub API allows it). No HTTP plugin.

## Screen spec
```
+--------------------------------------------------+
| [Files] [Token] [GitHub] [Notify] [Reset text]   |  top bar
+--------------------------------------------------+
| Log: last 5 results, one line each               |  small, grey
+--------------------------------------------------+
|                                                  |
|  CodeMirror editor, fills the rest of the screen |
|                                                  |
+--------------------------------------------------+
| [Tab] [Shift+Tab] [ ] [Undo] [Redo]               |  keyboard toolbar
+--------------------------------------------------+
```
- **Editor:** markdown mode, line wrapping on, spell check on (`spellcheck="true"` on the content element), and Tab / Shift+Tab indenting list items. It starts with the sample text below.
- **Keyboard toolbar:** sits at the bottom of the screen. On Android it must stay **directly above the on-screen keyboard** while typing. Use `window.visualViewport` to position it. If Android also needs `windowSoftInputMode="adjustResize"`, or edge-to-edge handling, in the Android project files, that's allowed. Buttons: indent, outdent, insert `- [ ] `, undo, redo. Tapping a button must not close the keyboard.
- **Log:** every button writes a line like `PASS Files: wrote, read back and listed 1 note` or `FAIL GitHub: 401 Bad credentials`. Never write the token into the log.
- **Reset text:** restores the sample text.

### Sample text
Generate a markdown checklist of exactly **500 lines**, nested up to **5 levels** (2-space indents). Mix `- [ ]`, `- [x]` and `- ` plain items. About a third of the lines should be Vietnamese, with accents, e.g. `- [ ] Mua rau muống và cà chua`. Generate it in code, not as a big pasted string.

## Buttons
- **Files:** in the app's private data folder (Android private storage; app data on Windows), write `Test/Sample note.md` (create the folder), read it back, compare, then list the folder. Log PASS if all three work.
- **Token:** first press asks for a token (a password-style field), saves it in secure storage, and logs PASS. Every press after that, and after an app restart, reads it back and logs `PASS Token: found (ends …abcd)`, showing only the last 4 characters.
- **GitHub:** asks once for a test repo name (`owner/repo`) and keeps it in normal app storage (it isn't secret). Using the saved token: read `README.md`, then create or update `stage0/test-<timestamp>.md` with the Contents API. Log the HTTP results.
- **Notify:** on Android, ask for the notification permission if needed, then schedule a notification for **10 seconds** later: "Stage 0: 2 changes not synced, tap to sync". Tapping it must open the app. On Windows, just show a notification.
- **Leaving the app (no button):** listen for `visibilitychange`. When the page becomes hidden, start a GitHub write of `stage0/leave-<timestamp>.md` straight away (if a token and repo are saved), and log the result when it finishes, if it does. This is check 9: the user will see whether the file appears on GitHub after switching apps.

## Steps
1. Scaffold `spike/` with the React + TypeScript template and add the Android target (`tauri android init`).
2. Build the screen, the editor and the buttons above.
3. Run it on Windows (`tauri dev`) and take screenshots.
4. Build an Android debug APK. If you can, run it on the Android emulator and take screenshots there too.
5. Write `spike/HOW-TO-TEST.md` for the user: how to install the APK on a phone, how to run the Windows build, and the 10 checks from section 4 as a table with empty **Result** and **Notes** columns.

## Tests
None. This is a manual test app. Don't add a test framework.

## Out of scope
- Anything from the real app: page tree, sync logic, settings, the storage layer, styling beyond plain and readable.
- Release builds, signing, icons.

## Done when
- [x] `spike/` runs on Windows with `tauri dev`.
- [x] An Android debug APK builds. Its path is given in the pull request (don't commit the APK).
- [x] Every button logs PASS or FAIL. The token never appears in the log, the code or the screenshots.
- [x] Screenshots in `tasks/screenshots/001/` (Windows, plus the emulator if possible).
- [x] `spike/HOW-TO-TEST.md` written.
- [x] Only the allowed dependencies, and the token plugin choice explained.
- [x] Pull request opened with the description from `AGENTS.md`.

## What the user does after (not the implementer)
- Install the tools: Node.js LTS, Rust (rustup, MSVC), VS Build Tools ("Desktop development with C++"), Android Studio with SDK and NDK. These are needed **before** this task can run.
- Create a throwaway **test** repo on GitHub, and a fine-grained token limited to that repo only (Contents: read and write). Never the real notes repo.
- Run the 10 checks on the PC and phone, and fill in the Result column.
