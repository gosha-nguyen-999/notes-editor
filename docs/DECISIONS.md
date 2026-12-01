# Notes Editor: Decisions

Last updated 1 Dec 2026. This is the master plan. It tracks what is agreed and what is still open. The goal: a light notes tool that shows I build and ship my own tools. Notion is too heavy for personal notes, so this is plain markdown with nested pages, synced through a GitHub repo the user brings.

Status values: **Agreed** means settled in discussion. **Proposed** means recommended but not yet confirmed. **Open** means a choice still to make.

Release groups: **v1** is the first release. **V2** is planned for the next version. **Wishlist** is nice to have, with no commitment.

## 1. Requirements (Agreed)

### Users and platforms
- One person per notes repo. Anyone can use the app with their own repo. Nothing about me or my repo is built in.
- Native apps for Windows and Android (minimum **Android 12**).
- A web version as the fallback for Mac and other machines, and as the CV demo. It copies the desktop and mobile behaviour; it has no separate design.
- Light mode only.

### Repos and setup
- **Code repo** (`notes-editor`, this repo) and **notes repo** are completely separate.
- The user brings their own notes repo and their own GitHub token.
- First launch shows a setup screen: notes repo, branch, token.
- v1 onboarding: a public **template repo** (`notes-template`) with a welcome page, example pages (toggle, checklist, nested page) and default settings. The user clicks GitHub's "Use this template" to get their own private copy. It holds nothing personal.
- The notes repo should be private. My own notes repo is never shared; nobody else uses it.
- The web demo uses a separate public demo repo with sample notes. Edits there stay in the browser.

### Settings
| Setting | Where |
|---|---|
| Notes folder inside the repo, list indent size | Notes repo, `.notes-editor/settings.json` (same on every device) |
| Custom shortcuts (desktop and Android kept separate) | Notes repo, same file |
| GitHub token | Device only: OS credential store; browser storage on the web. Never in a repo. |
| Fold state, recent list, last opened page, window and font size | Device only (app data folder; browser storage on the web). Kept out of the repo so they don't create commits. |

### Notes and nested pages
- Notes are plain markdown (.md) files. On Windows and Android they are real files in a local folder: instant, offline, usable without the app.
- A page can have child pages, with no depth limit. The children of `X.md` live in a folder `X/` beside it. Only pages are visible; folders are just how they're stored. A folder appears with the first child and is removed with the last.
- Sidebar page tree, with a breadcrumb above the open page. On Android the tree is a full screen; back or the breadcrumb goes up.
- Create, rename, move ("Move to…") and delete pages. Deleting a page deletes its children after a warning. Pages are sorted alphabetically.
- Every create, rename, move or delete is one commit on GitHub.

### Page names
- The file name is the page title. Vietnamese and emoji are fine.
- Forbidden characters (`/ \ : * ? " < > |`) give an error; the name isn't saved.
- Trailing dots and spaces are removed.
- Duplicate check: under one parent, two pages can't have names that differ only by capital letters (compared after NFC). Changing only the capitals of a page is allowed.
- All names are stored in Unicode **NFC**. Search compares in NFC and ignores capital letters.

### Editing
- Nested bullets, numbered lists and checkboxes, mixed in any combination. Tab / Shift+Tab indent and outdent; Enter continues a list. No indented plain text.
- **Checkboxes**: click or Ctrl+Enter to tick. Ticked items are struck through (not hidden).
- Markdown styling with symbols dimmed: headings, bold, italic, strikethrough, code, quotes, dividers. Tables stay plain markdown text.
- **Folding** by heading and by list item, for quick folding while reading. Fold state is per device.
- **Toggle blocks** (like Notion's toggle or Confluence's "expand"), stored as HTML `<details><summary>Title</summary> … </details>`. Any content can go inside, including other toggles. The file can say whether a toggle starts closed, so it is the same on every device and on GitHub. The editor hides the tags and shows a ▶ line. The app adds the blank lines GitHub needs.
- **Links**: clicking a link shows **Open · Edit · Copy**. Edit opens a small form (Text, URL). Ctrl+click opens directly on Windows. Ctrl+K inserts or edits a link. Pasting a URL over selected text makes a link. Long URLs are shortened on screen; the file keeps the full URL. Non-web links (for example `slack://`) open in the system's app.

### Navigation and search
- Page tree, Ctrl+P quick switcher, recent pages list, search across all pages.
- Quick capture: new-page button in the app.

### Shortcuts
Configurable through `settings.json` in v1, with a clash check. Same shortcuts with a hardware keyboard on Android and on the web.

Built into the editor (CodeMirror 6; to be confirmed in stage 0): undo/redo, clipboard, word moves, Alt+↑/↓ move line, Ctrl+Shift+K delete line, Ctrl+F / Ctrl+H find and replace, Ctrl+Shift+[ / ] fold and unfold, Ctrl+Alt+[ / ] fold and unfold all, Enter and Backspace for list markers, Tab / Shift+Tab (one setting).

To build:
| Action | Shortcut |
|---|---|
| Bold / italic / strikethrough | Ctrl+B / Ctrl+I / Ctrl+Shift+X |
| Insert or edit link | Ctrl+K |
| Toggle checkbox | Ctrl+Enter |
| Heading 1/2/3, normal text | Ctrl+Alt+1/2/3, Ctrl+Alt+0 |
| Numbered / bulleted / checkbox list | Ctrl+Shift+7 / 8 / 9 |
| Wrap selection in a toggle block | Ctrl+Shift+T |
| Quick switcher / search all pages | Ctrl+P / Ctrl+Shift+F |
| New page / new child page | Ctrl+N / Ctrl+Shift+N |
| Back / forward | Alt+← / Alt+→ |
| Sync now | Ctrl+S |

Overridden editor defaults: Ctrl+I (was select parent syntax), Ctrl+Enter (was insert blank line), Ctrl+click (was add a cursor; that moves to Alt+click).

Android: a toolbar above the keyboard with indent, outdent, checkbox, bold, link, toggle block and undo.

### Sync
- The notes repo on GitHub is the shared copy that all devices sync with.
- No note is lost: every local change is kept until GitHub confirms it.
- Conflict on a page: keep mine / take theirs / keep both, shown on that page.
- One overall sync status (not one per page).
- History: GitHub's own history is enough.
- Commits are batched so history stays readable.

### Non-functional
- Light and fast, nothing waiting on the network. App size: a few dozen MB is fine.
- Works offline.
- Cheap to build: low token budget, small tasks.
- Expected scale (my Notion today): about 350–450 pages, up to 8 levels deep, typical page 100–250 lines, longest about 500.

### Obsidian
- Compatibility is nice to have. It doesn't drive design choices.

## 2. Later

### V2
- Migration of my active Notion areas (Envato, Personal Todo, Jobseeking, Ôn luyện), by script in a separate private repo. Only for me.
- Settings screen for shortcuts.
- Better onboarding (beyond the template repo).
- `[[Page links]]` between pages, updated on rename and move.
- History of a page inside the app.
- Android: sharing text into the app from other apps.

### Wishlist
- Tabs on Windows (5–6 open).
- Page icons (emoji).
- Side-by-side merge view for conflicts (for consideration).

### Out of scope
- Collaboration, real-time sync, Notion-style blocks, databases, page properties, embeds, drag handles, plugins, AI features.
- Hiding done items, dark mode (not needed).
- Images and attachments in v1.

## 3. Technical plan

### Agreed
- **Storage layer:** the editor never touches files or GitHub directly. One interface (`listTree`, `read`, `write`, `createPage`, `rename`, `move`, `delete`, `sync`), with one implementation for the apps (real files) and one for the web (browser database).
- **Development on Windows:** Claude Code in PowerShell, Windows git only, `.gitattributes` for line endings.
- **Plan and code:** this repo, cloned at `C:\Claude\notes-editor`. Private for now; made public once there is something to show, after checking `docs/`.
- **Build workflow:** Claude (Opus) plans, writes task files and tests, and reviews the risky parts (sync, conflicts, storage). An implementer model writes code from `tasks/NNN-name.md`, tests first, and must not edit `tests/`. Small tasks, new sessions often, no model switch mid-session. Implementer: Gemini 4 Neon through Antigravity (still to check it's in the model picker); fallback Claude Sonnet at medium effort.

### Proposed
| Area | Proposal | Trade-off |
|---|---|---|
| App framework | Tauri 2 for Windows and Android. | Android support is newer and rougher. Flutter is safer on Android but has no editor as good as CodeMirror. With size relaxed, Flutter is a real fallback if stage 0 fails. |
| Editor | CodeMirror 6 with markdown. | Fully hiding markdown symbols (Obsidian's Live Preview) is later work. |
| Language | TypeScript for the interface and sync; Rust only for file access. | Sync can't run as a native background task without moving it to Rust. |
| When to commit | Save locally within about a second. Commit after 30–60 s without typing, when leaving a page, or on Ctrl+S. | Up to a minute of edits is on one device only. |
| Sync design | Keep each file's last-synced SHA to detect conflicts. Push multi-file changes as one commit with GitHub's Git Data API. Design delete and rename sync before writing sync code. | More work than the one-file Contents API, but needed for nested pages. |
| Builds | Windows and Android build locally on Windows. GitHub Actions later, for releases and the web demo. | — |
| Stage 0 | A small Tauri test app on Android before any editor work. | A few days spent before the real work. |
| Web limits | Syncs only while the tab is open; clearing site data removes the local copy; the token is in browser storage. | Stated plainly in the README. |

### Open
| Question | Options | Recommendation |
|---|---|---|
| How the app talks to GitHub | REST API, or real git in the app (isomorphic-git). | REST API, with the sync design above. |
| Sign-in | Fine-grained personal access token, or OAuth device flow. | Token for v1, limited to the notes repo with contents read/write. |
| Interface framework | Plain TypeScript, Svelte or Preact. | Svelte. |
| Android notes folder | App's private storage, or a folder the user picks. | App storage for v1. |
| Distribution | Windows: unsigned installer or code-signed. Android: APK or Play Store. | Unsigned installer and directly installed APK for v1. Revisit as others start using it. |

## 4. Stages
0. **Android test (Proposed):** a small Tauri app on my phone.
1. **Windows app:** editor, local files, nested pages, toggle blocks, GitHub sync, conflicts, search, setup screen, storage layer. The main work.
2. **Android app:** same code, phone layout, keyboard toolbar, recent list.
3. **Web version:** browser storage, GitHub Pages, demo repo.

## 5. Risks
- Tauri on Android may need workarounds (hence stage 0).
- Android build setup (SDK, NDK, signing) takes time.
- Sync bugs can lose notes: keep local changes until confirmed, test conflicts on purpose.
- Nested pages make renames and moves touch many files: one commit, and they must survive a conflict.
- Toggle blocks mix HTML into markdown: the editor must not break the `<details>` structure while editing inside it.

## 6. README and interview notes
- The problem: Notion is too heavy for personal notes.
- Why it feels light: local files, one plain-text editor, nothing waiting on the network. Notion is slow because of its block model and server sync, not because of Electron.
- One-line pitch: local-first notes with nested pages, synced through your own GitHub repo, nothing to host.
- Comparison with SilverBullet, the closest open-source project: it needs a server; this needs nothing to host.
- What I cut and why (see Out of scope).

## Change log
- 1 Dec 2026: requirements settled (see `PLAN-REVIEW.md` section 7 for the Notion findings). Added nested pages, toggle blocks, checkboxes, editable links, page name rules (NFC), configurable shortcuts, bring-your-own notes repo with a template repo, settings split between repo and device. Size target relaxed. Tabs moved to the wishlist. Obsidian compatibility made optional. Migration moved to V2. Folded in the Handoff decisions (Windows development, build workflow).
- 30 Nov 2026: development moved to Windows. Plan moved from `C:\Claude\Shared` into this repo.
- 30 Nov 2026: created from the first planning discussion. Dropped browser-only as the main approach.
