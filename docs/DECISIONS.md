# Notes Editor: Decisions

Last updated 1 Dec 2026. This is the master plan. It tracks what is agreed and what is still open. The goal: a light notes tool that shows I build and ship my own tools. Notion is too heavy for personal notes, so this is plain markdown with nested pages, synced through a GitHub repo the user brings.

Status values: **Agreed** means settled in discussion. **Proposed** means recommended but not yet confirmed. **Open** means a choice still to make.

Release groups: **v1** is the first release (Windows and Android). **V2** is planned for the next version. **Wishlist** is nice to have, with no commitment.

## 0. Guiding principle and edge (Agreed)

**Lightweight first.** A feature goes in only if it is part of taking notes, organising pages or syncing them, and it adds no setup. This keeps the app from turning into another Obsidian.

**Why it's worth building (the edge over Obsidian and Notion):**
- Notion-style **nested pages and toggles**, in plain markdown. Obsidian needs a plugin for pages with children and has no toggle that GitHub also shows.
- **Conflict-safe GitHub sync built in, on PC and phone.** Obsidian's sync is paid; its free Git plugin is unreliable on phones and leaves raw conflict markers.
- **Instant capture**: a thought saved in about 2 seconds, from anywhere.
- **Faithful Notion import**: nested pages, toggles and checkboxes keep their structure.
- **Any browser, nothing to install** (web version, V2). Obsidian has no web version.
- Lighter install and memory use (no bundled browser engine), free, open source, no plugins to assemble.

Where Obsidian stays ahead: maturity, plugins, Live Preview, iOS and Mac. We don't claim "faster" without measuring it.

**Pitch:** Notion-style nested pages and toggles in plain markdown, synced to your own GitHub between PC and phone, with instant capture. Built in, free, no plugins, nothing to host. Import from Notion and keep your structure.

**Why plain .md:** everything goes through GitHub, so plain text makes the system easy to debug and maintain: every sync is readable line by line on github.com, a broken note can be fixed there or in any editor, and tests compare plain text. Obsidian is built on the same idea (plain .md files, CodeMirror 6, often synced with Git).

## 1. Requirements (Agreed unless marked)

### Users and platforms
- One person per notes repo. Anyone can use the app with their own repo. Nothing about me or my repo is built in.
- v1: native apps for Windows and Android (minimum **Android 12**).
- V2: a web version as the fallback for Mac and other machines, and as the CV demo. It copies the desktop and mobile behaviour.
- Light mode only.

### Repos, setup and security
- **Code repo** (`notes-editor`, this repo) and **notes repo** are completely separate.
- The user brings their own private notes repo and a fine-grained GitHub token limited to that one repo (Contents: read and write). A notes repo is never shared with other users of the app.
- First launch shows a setup screen: notes repo, branch, token.
- v1 onboarding: a public **template repo** (`notes-template`) with a welcome page, example pages (toggle, checklist, nested page) and default settings. The user clicks GitHub's "Use this template" to get their own private copy. It holds nothing personal.
- If the token expires or is revoked, sync pauses with a clear prompt to update it. Unsynced local changes stay intact.
- A "Sign out / clear token" action.
- Only `<details>` and `<summary>` are rendered as HTML (as toggles). All other HTML in a note is shown as plain text. This protects the token from malicious content, which matters most on the web.
- If the settings file in the repo is broken by hand-editing, the app falls back to defaults and shows a warning that doesn't block work.

### Settings
| Setting | Where |
|---|---|
| Notes folder inside the repo, list indent size, default folder for quick capture | Notes repo, `.notes-editor/settings.json` (same on every device) |
| Custom shortcuts (desktop and Android kept separate) | Notes repo, same file |
| GitHub token | Device only: OS credential store; browser storage on the web. Never in a repo. |
| Fold state, recent list, last opened page, window and font size | Device only (app data folder; browser storage on the web). Kept out of the repo so they don't create commits. |

### Notes and nested pages
- Notes are plain markdown (.md) files.
  - **Windows:** real files in a local folder the user picks. Instant, offline, usable without the app. Changes made by other programs are picked up when the app regains focus.
  - **Android:** the app's private storage. Only the app sees the files; GitHub holds the real copy. Uninstalling deletes the local copy, so unsynced changes would be lost.
- A page can have child pages, with **no depth limit**. The children of `X.md` live in a folder `X/` beside it. Only pages are visible; folders are just how they're stored. A folder appears with the first child and is removed with the last.
- **Long paths:** the app supports Windows paths longer than 260 characters. Past 260, it warns that other Windows programs may not open the file.
- Files other than .md in the repo are ignored and left untouched. A folder with no matching .md file but with pages inside it (at any depth) gets an empty .md file created by the app, on start and after each sync, so it becomes a normal page (listed in the sync log). A folder with no pages inside is ignored and left untouched. The app never deletes a folder that has no matching .md file.
- Sidebar page tree, with a breadcrumb above the open page. On Android the tree is a full screen; back or the breadcrumb goes up. Long breadcrumbs on Android are shortened with an expandable "…".
- Create, rename, move ("Move to…") and delete pages.
  - Moving a page into itself or one of its children is blocked. A name clash at the target gives an error.
  - Deleting a page deletes its children after a warning, which also says if any of them have unsynced changes.
- Pages are sorted alphabetically with **natural number order** ("Week 2" before "Week 10").
- **Trash**: deleted pages (with their children) go to a simple trash list and can be restored for 30 days. After that they are gone from the app but still in GitHub history.

### Page names
- The file name is the page title. Vietnamese and emoji are fine.
- Invalid names give an error and aren't saved: forbidden characters (`/ \ : * ? " < > |` and control characters such as tabs), empty or blank names, names starting with a dot, and Windows reserved names (CON, PRN, AUX, NUL, COM1–COM9, LPT1–LPT9).
- Trailing dots and spaces are removed.
- **Length:** a file name can be at most 255 bytes, which is Android's limit (about 80 Vietnamese characters, fewer with emoji). Longer names are trimmed to fit, at a whole character, and the app shows the trimmed name.
- Duplicate check: under one parent, two pages can't have names that differ only by capital letters (compared after NFC). Changing only the capitals of a page is allowed.
- All names are stored in Unicode **NFC**.

### Editing
- Local autosave about 500 ms after typing stops, so a crash loses nothing.
- Nested bullets, numbered lists and checkboxes, mixed in any combination. Tab / Shift+Tab indent and outdent; Enter continues a list. No indented plain text.
- **Checkboxes**: click or Ctrl+Enter to tick. Ticked items are struck through (not hidden).
- Markdown styling with symbols dimmed: headings, bold, italic, strikethrough, code, quotes, dividers. Tables and existing image links stay plain markdown text in v1.
- **Paste**: pasting formatted text converts headings, lists, bold, italic and links to markdown. Ctrl+Shift+V pastes plain text.
- **Folding** by heading and by list item. Both are remembered per device.
- **Toggle blocks** (like Notion's toggle or Confluence's "expand"), stored as HTML `<details><summary>Title</summary> … </details>`, with the blank lines GitHub needs so the inside renders as markdown.
  - Any content can go inside, including other toggles. Tested to 3 levels of nesting in v1.
  - The editor hides the tags and shows a ▶ line. An action removes a toggle while keeping its content.
  - **Default state** (start closed / start open) is stored in the file and changed only by a command, so it is the same on every device and on GitHub.
  - **Peeking** (clicking a toggle while reading) never changes the file. What you opened is remembered on that device, also after a restart, like folds (Notion-like). A new device starts from the file's default. It reuses the fold-state storage.
- **Move a list item with its children**: Alt+↑/↓ on a list item moves the item and everything nested under it.
- **Insert today's date**: Alt+D, format `YYYY-MM-DD` (no format setting).
- **Links**: clicking a link shows **Open · Edit · Copy**. Edit opens a small form (Text, URL). Ctrl+click opens directly. Ctrl+K inserts or edits a link. Pasting a URL over selected text makes a link. Bare URLs longer than 50 characters are shortened on screen (`domain.com/path…`); `[text](url)` shows the text. The file keeps the full URL. Non-web links (for example `slack://`) open in the system's app.

### Navigation and search
- Page tree, Ctrl+P quick switcher, recent pages list.
- **Search** across all pages, titles and body, including text inside closed toggles. It compares in NFC, ignores capital letters, and ignores Vietnamese accent marks ("hoa" finds "hòa", "hóa").
- A search result opens the page **at the match**, highlighted, with Next / Previous through the matches.
- **Reopen where you left off**: on start, the last page opens at the same scroll position and cursor.
- Keyboard navigation of the page tree (arrow keys, Enter to open, F2 to rename).
- A shortcut cheat sheet (Ctrl+/) listing every shortcut.
- Quick capture: a new-page button that creates the page in the default capture folder (the top level unless set).
- **Instant capture (Windows, v1):** a global shortcut (Ctrl+Alt+N, configurable) opens a small capture box over any app, even when the main window is closed or hidden. Type, press Enter, and the text is added to an **Inbox** page (in the capture folder). Target: about 2 seconds from shortcut to saved. Esc cancels.
- Android: a header or side menu with Search, Quick switcher, Quick capture, sync status and Sync now, and page actions (Rename, Move to, New child page, Delete).

### Shortcuts
- Configurable through `settings.json` in v1, with a clash check. A settings screen for them comes in V2.
- **Browser-safe keys everywhere**, so the web version in V2 behaves the same.
- Ctrl on Windows and Android hardware keyboards; Cmd on Mac (web, V2).

Built into the editor (CodeMirror 6; to be confirmed in stage 0): undo/redo, clipboard, word moves, Alt+↑/↓ move line, Ctrl+Shift+K delete line, Ctrl+F / Ctrl+H find and replace, Ctrl+Shift+[ / ] fold and unfold, Ctrl+Alt+[ / ] fold and unfold all, Enter and Backspace for list markers, Tab / Shift+Tab (one setting).

To build:
| Action | Shortcut |
|---|---|
| Bold / italic / strikethrough | Ctrl+B / Ctrl+I / Ctrl+Shift+X |
| Insert or edit link | Ctrl+K |
| Toggle checkbox | Ctrl+Enter |
| Heading 1/2/3, normal text | Ctrl+Alt+1/2/3, Ctrl+Alt+0 |
| Numbered / bulleted / checkbox list | Ctrl+Shift+7 / 8 / 9 |
| Wrap selection in a toggle block | Ctrl+Shift+. |
| Paste as plain text | Ctrl+Shift+V |
| Quick switcher / search all pages | Ctrl+P / Ctrl+Shift+F |
| New page / new child page | Alt+N / Alt+Shift+N |
| Instant capture (global, works from any app) | Ctrl+Alt+N |
| Back / forward | Alt+[ / Alt+] |
| Sync now (with a short status message) | Ctrl+S |

Overridden editor defaults: Ctrl+I (was select parent syntax), Ctrl+Enter (was insert blank line), Ctrl+click (was add a cursor; that moves to Alt+click).

Android: a toolbar above the keyboard with indent, outdent, checkbox, bold, link, toggle block and undo.

### Sync
- The notes repo on GitHub is the shared copy that all devices sync with.
- No note is lost: every local change is kept until GitHub confirms it.
- **When:** on app start and focus, 30–60 seconds after typing stops while online, on Ctrl+S or the Sync button, when leaving the app on Android (switching away or locking the screen), and before closing on Windows (waits a few seconds at most, then closes).
- **Sync reminder (Android):** sync only runs while the app is open. If you leave the app with changes that couldn't sync (offline, or it ran out of time), the phone schedules a reminder notification ("2 changes not synced, tap to sync"). Tapping it opens the app, which syncs. The reminder is created on the phone, so nothing has to be hosted. It's cancelled if a later sync succeeds.
- **Commits:** all queued edits and page operations (create, rename, move, delete) go in one commit per sync, with a readable message (for example "Sync: 2 edited, 1 moved"). A page operation is never split across commits.
- **Status:** one overall status: Synced, Syncing, Offline (N pending), Conflicts (N), Error. Clicking Conflicts opens a list of the affected pages.
- **Automatic merge:** when the same page changed on two devices but on different lines, the changes merge automatically.
- **Page conflicts:** when the same lines of a page changed on two devices, the user chooses keep mine / take theirs / keep both, on that page. Keep both saves the other copy as `<Title> (conflict YYYY-MM-DD HHMM)` under the same parent; child pages stay with the original.
- **Structural conflicts** (a page edited here but deleted or moved on another device, or the same new name created on two devices) keep both copies; edits are never dropped silently.
- History: GitHub's own history is enough.
- **Sync log**: a readable list of recent syncs and errors, for troubleshooting.

### Non-functional
- No analytics or tracking of any kind.
- Interface in English only in v1; notes can be in any language.
- Light and fast, nothing waiting on the network. Works fully offline.
- Cheap to build: low token budget, small tasks.
- Expected scale (my Notion today): about 350–450 pages, up to 8 levels deep, typical page 100–250 lines, longest about 500; the two most-used pages are long checklists nested up to 5 levels.
- **Performance targets**, checked once per release at that scale. They are warning signs, not release blockers:
  | Measure | Target |
  |---|---|
  | Start | under 3 s |
  | Page switch | under 200 ms |
  | Search | under 500 ms |
  | Typing | no visible lag on a 500-line, 5-level checklist |
  | App size | under 100 MB |

### Obsidian
- Compatibility is nice to have. It doesn't drive design choices.

## 2. Later

### V2
These 4 features, built in this order, ending with the V2 (`0.2.0`) polish & release build (task 047).
1. **Duplicate page** (prompts whether to include sub-pages when a page has children; one-click otherwise) and **copying a page out as formatted text** (for pasting into Slack or email).
2. **`[[Page links]]`** between pages, kept correct on rename and move:
   - Stored in `.md` as the full page path from the notes root, with an optional display label (`[[Work/Week 2]]` or `[[Work/Week 2|Sprint]]`). Shown in the editor as the page's short name (`Week 2`) or custom label when the cursor is outside `[[…]]`, expanding when the cursor is inside.
   - Inserted by typing `[[` (inline accent-insensitive page picker) or by choosing **Copy link** in a note's menu (`⋯` / right-click / phone sheet) and pasting.
   - Clicking/tapping opens a popup (**Open** or **Create page** if missing · **Edit** · **Remove link**); `Ctrl+click` opens (or creates and opens) directly.
   - Kept updated across all notes on rename and move (preserving any custom `|label`). When duplicating a page *with* sub-pages, `[[…]]` links inside the copied subtree that point within that subtree remap to the new copies; duplicating *this page only* leaves links pointing to the originals.
3. **Page history** inside the app: read-only, from the GitHub commits.
4. **Images and attachments**: images first (paste, drop, or insert; shown in the page, kept next to the page and moved with it), other attachments after. Stored directly inside `<Page>/.assets/<file>` (linked with relative URI-encoded paths like `![alt](Week%202/.assets/img.png)` so unrelated non-`.md` files stay ignored and sub-page names never clash). Per-file size limit: **10 MB**.

### V3
5. **Notion importer** for everyone, replacing the private migration script. Comes after image support, so images and attachments are imported too. Supports both **HTML** (preserves `<details>` toggles) and **Markdown & CSV** Notion `.zip` exports (including nested zip-inside-zip) using **`fflate`** (approved npm dependency), importing safely into a new `Imported from Notion` folder keeping structure, toggles as `<details>`, checkboxes, `[[Page links]]`, images/attachments (up to 10 MB, skipping oversized with a warning), and cleaned filenames (NFC, forbidden characters, 255-byte limit). I'm its first user.
6. **Google sign-in and Google Drive** (not planned yet): "Continue with Google" on first launch, with a hidden app folder (`drive.appdata`) holding the device list and repo choice; the sync setup triggers when a second device signs in (the first device uploads first). Drive becomes a second sync provider, the easy default for non-developers; GitHub stays the advanced option. Needs a Google Cloud project, consent screen, leaving Testing mode (sign-ins expire after 7 days otherwise), a privacy page, and a mini stage 0 on Android (community `tauri-plugin-google-auth`, and file visibility across devices with `drive.file`). Drive limits to design for: no all-or-nothing moves (needs a move journal), no "save only if unchanged" (check versions before and after), duplicate names, per-file history only.
7. **Web version** (not planned yet; Mac fallback and public demo). Demo mode uses a public demo repo with sample notes; edits stay in browser storage, with "Reset demo" and "Connect my repo" actions. Starts with a throwaway prototype (browser storage, token safety), like stage 0.

### Wishlist
- **Spell check** (moved from v1 after stage 0, then from V2): the web view never underlines misspellings inside CodeMirror on Chromium 152, though a plain text box works ([open CodeMirror thread](https://discuss.codemirror.net/t/native-spellcheck-is-never-applied-to-a-codemirror-6-editing-host-on-chromium-152-electron-44/9886)). Use the system's spell check if an update fixes it; otherwise our own checker (Hunspell dictionary, CodeMirror underlines, right-click suggestions; English, Vietnamese optional). It can be turned off.
- **Agent access** (moved from V2): AI agents can read and edit notes through the notes repo; the app treats their commits like another device syncing.
  - A coding agent on the PC (Claude Code, Antigravity) clones the notes repo and pushes. An assistant elsewhere (phone, web) connects to GitHub with its own token, limited to the notes repo and read-only unless editing is wanted.
  - `NOTES-FORMAT.md` in the notes repo (and in the template repo) tells agents the rules: `X.md` plus `X/` for child pages, name rules, `<details>` toggles, checkboxes, don't touch `.notes-editor/` or `.trash/`, quick notes go to `Inbox.md`.
  - **Clear warning to the user**, in the README's agent section and in the template repo's README, before any setup steps: giving an agent access sends your note contents to that AI provider. Use a separate token per agent so each can be revoked on its own, start read-only, and keep passwords and other secrets out of notes.
- GitHub sign-in without tokens (GitHub App, device flow) (moved from V2).
- **Instant capture on Android** (moved from V2): a Quick Settings tile or home-screen widget that opens straight into a capture box, writing to the same Inbox page.
- Settings screen for shortcuts and for the other repo settings (notes folder, indent size, capture folder). In v1 these are set on the setup screen or in the settings file. (Moved from V2.)
- App updates: the app checks for a new version and offers to install it. (Moved from V2.)
- Better onboarding (beyond the template repo). (Moved from V2.)
- Android: sharing text into the app from other apps (lands in the Inbox page). (Moved from V2.)
- Native Mac app (Tauri can build one; needs a Mac or a GitHub Actions Mac machine, and signing). Until then the web version is the Mac fallback.
- Tabs on Windows (5–6 open).
- Built-in agent tool (our own MCP server with actions like "search notes" and "add to Inbox"), only if agent access through the repo feels clumsy.
- Page icons (emoji), stored separately from the file name so they don't affect sorting.
- Side-by-side merge view for conflicts (for consideration).
- True background sync on Android (runs while the app is closed). It would need the sync written a second time in Rust or Kotlin.
- Android: notes in a shared folder that other apps can see.
- Page templates (for example a 1:1 meeting page).
- Showing when a page was last edited.

### Out of scope
- Collaboration, real-time sync, Notion-style blocks, databases, page properties, embeds, drag handles, plugins, AI features.
- Hiding done items, dark mode (not needed).
- Several notes repos in one app.
- Encryption of notes on disk or on GitHub. Passwords belong in a password manager, not in notes.

## 3. Technical plan

### Agreed
- **Storage layer:** the editor never touches files or GitHub directly. One interface (`listTree`, `read`, `write`, `createPage`, `rename`, `move`, `delete`, `sync`), with one implementation for the apps (real files) and, in V2, one for the web (browser database). Built from the start so the web version needs no rewrite.
- **App framework: Tauri 2** for Windows and Android (and later Mac, if ever). Chosen for one codebase, small size, and an interface that becomes the web version. Android is its least proven part, so stage 0 is the gate.
- **Editor: CodeMirror 6** with markdown. It edits the markdown text directly, which fits plain .md through GitHub; it has folding, list editing, decorations, keymaps and search built in; Obsidian's Android app proves it works in Android's web view. Fully hiding markdown symbols (Live Preview) is later work.
- **Platform-layer rule:** the interface never calls Tauri directly. Every native call (files, token, paths) goes through our storage and platform layer, so the web version (V2) swaps implementations instead of rewriting code.
- **Fallbacks if stage 0 fails on Android:** keyboard toolbar → Capacitor for Android; typing → Flutter for Android. Windows stays on Tauri either way.
- **How the app talks to GitHub: the REST API**, not real git in the app. It works the same in the apps and the browser with nothing to host, and keeps no full history on the phone. (Real git needs a relay server in the browser and is the slow, unreliable phone sync we want to beat.)
- **Sync design:**
  - The app remembers the last commit it synced and a fingerprint (SHA) of each file at that point, plus a copy of each file's last-synced text (the common base for merges).
  - Each sync is one commit, built with GitHub's Git Data API: upload changed files, build the new folder tree, create the commit, then move the branch. If the branch moved in between (another device synced), nothing is half-done: fetch the changes and retry.
  - When the other device synced too, each file is sorted: changed only there → download; changed only here → upload; changed in both → merge.
  - Renames and moves are a delete plus an add in the same commit; the structural conflict rules handle edge cases. Delete and rename sync is designed in detail before sync code is written.
  - First download on a new device: the apps fetch the repo as one archive; the web version (V2) fetches files one by one.
  - Well inside GitHub's limits: about 5 requests per sync plus one per changed file, against 5,000 an hour.
- **Automatic merge (v1):** when the same page changed on two devices but on **different lines**, the changes are merged automatically (a three-way merge, as git does), using a ready-made library. The conflict prompt appears only when the **same lines** changed. Odd merges in rare cases stay visible in GitHub's history.
- **Interface: React with TypeScript.** Chosen because an AI writes most of the code, and React is what models write most reliably (Svelte 5's syntax change trips them up). Its extra ~45 KB doesn't matter for an app loaded from disk.
- **Language:** TypeScript for the interface, sync and merge (so the web version reuses it). Rust only for the thin native layer: files, token storage, long paths. Sync runs only while the app is open (see Sync).
- **Interface workflow:** Claude writes each screen's spec in its task file (rough layout sketch, behaviour, keys), plus one shared style file (font, spacing, colours, light mode). The implementer builds it and checks it with screenshots; the user reviews the look; Claude reviews the code, in depth only for sync, conflicts and storage.
- **Storage provider and sign-in (v1): GitHub**, with a token and a guided setup screen (pre-filled token link, one token per device created on that device, saved in a password manager). Get the whole flow right on GitHub first.
- **Provider-agnostic sync engine:** change detection, merge and conflict handling are separate from where files live, so Google Drive can be added later as a second provider without a rewrite, and users can switch between them.
- **Welcome and sign-in screen (first launch):**
  - **This device only:** local editing, no account needed.
  - **Sync with GitHub:** guided token setup (v1).
  - **Google:** hidden until V2.
  - **Switching** (for example device only → GitHub, later GitHub ↔ Google) works like setting up a new account, with the choice to import notes from the other account type if it has any. The old account's notes are left untouched.
  - **Offline first launch:** options that need the internet are greyed out, with the reason shown ("Needs an internet connection").
  - **Second device:** triggered when you connect to an account that already has notes (detection below).
  - **How the app knows an account already has notes (Agreed):** The first device to connect writes a marker, `.notes-editor/settings.json`, into the repo (it holds the repo settings anyway). When a device connects:
    - **Marker found** → existing notes: download them ("Your notes are being downloaded"). If this device also has local notes (from device-only mode), ask: **Merge them in**, **Import as a separate folder** (e.g. `Imported from <device>`), or **Discard local notes** (with a warning).
    - **Repo empty, or only the template files** → first device: upload this device's notes and write the marker.
    - **Markdown files but no marker** (a repo not made by this app) → ask "Use these files as your notes?" before touching anything.
    - Each device also writes a small entry in `.notes-editor/devices/` (name, platform, last sync), so Settings can list connected devices. Google Drive (V2) uses the same marker in its hidden app folder.
- **Android notes folder:** the app's private storage.
- **Development on Windows:** Claude Code in PowerShell, Windows git only, `.gitattributes` for line endings.
- **Plan and code:** this repo, cloned at `C:\Claude\notes-editor`. Private for now; made public once there is something to show, after checking `docs/`.
- **Build workflow:** Claude (Opus) plans, writes task files and tests, and reviews the risky parts (sync, conflicts, storage). An implementer model writes code from `tasks/NNN-name.md`, tests first, and must not edit `tests/`. Small tasks, new sessions often, no model switch mid-session. Implementer: Gemini 4 Neon through Antigravity (still to check it's in the model picker); fallback Claude Sonnet at medium effort.

- **Builds:** Windows and Android build locally on this PC. GitHub Actions later, for releases and the web version.
- **Distribution (v1):** unsigned Windows installer (SmartScreen warns once) and a directly installed Android APK. Code signing and the Play Store are revisited when others use the app.
- **Web limits (V2):** stated plainly in the README: syncs only while the tab is open, clearing site data removes the local copy, the token is in browser storage.

### Open
| Question | Options | Recommendation |
|---|---|---|
| **Notion migration** | Secondary, not blocking v1. Only a few main pages need to come over, not the whole export; that can be done by hand or with a small local script once v1 works. Import scripts stay local, not committed; only small test files go into the test repo. The public Notion importer stays in V2. | Later, after v1 works. |

## 4. Stages
0. **Gate test (PASSED 5 Dec 2026, Tauri confirmed):** a throwaway one-screen Tauri app with CodeMirror, run on my phone and PC, before any real work. Needs the Windows **and** Android tools installed first (Node.js, Rust, VS Build Tools, Android Studio with SDK and NDK). We continue with Tauri only if it passes:
   | # | Check | Passes if |
   |---|---|---|
   | 1 | Vietnamese typing on Android (Gboard Telex) | Accents, backspace and suggestions behave normally in a 500-line checklist |
   | 2 | Vietnamese typing on Windows (Unikey, Windows Vietnamese keyboard) | Same |
   | 3 | Typing speed on the phone | No visible lag on a 500-line, 5-level checklist |
   | 4 | Toolbar above the phone keyboard | Stays visible, never hidden behind the keyboard |
   | 5 | Files in app-private storage | Write, read back and list a note |
   | 6 | Token storage | Saved securely, survives an app restart |
   | 7 | GitHub calls | Read and write a file in a test repo |
   | 8 | Spell check | Misspelled words are underlined (failed on Windows due to a CodeMirror/Chromium bug, not Tauri; spell check moved to V2, so this no longer gates) |
   | 9 | Leaving the app on Android | The app notices when you switch away, and a small GitHub write still finishes |
   | 10 | Reminder notification on Android | The notification permission is asked once, and a scheduled notification appears and opens the app |

   If 1, 3 or 4 fail, try known workarounds first, then the Android fallbacks in section 3. If 5–8 fail, look for another plugin.
1. **Windows app:** editor, local files, nested pages, toggle blocks, GitHub sync, conflicts, search, setup screen, storage layer. The main work.
2. **Android app:** same code, phone layout, menu, keyboard toolbar, recent list. Stages 1 and 2 together are v1.
3. **V2:** the 7 features in the order of the V2 list (section 2), one small task each or more.

## 5. Risks
- Tauri on Android may need workarounds (hence stage 0).
- Android build setup (SDK, NDK, signing) takes time.
- Sync bugs can lose notes: keep local changes until confirmed, test conflicts on purpose.
- Nested pages make renames and moves touch many files: one commit, and they must survive a conflict.
- Toggle blocks mix HTML into markdown: the editor must not break the `<details>` structure while editing inside it.
- Long paths and long names: deep nesting can pass Windows' 260-character limit (handled by the app, but other programs may fail), and Vietnamese names hit Android's 255-byte limit sooner than the character count suggests.

## 6. README and interview notes
- The problem: Notion is too heavy for personal notes.
- Why it feels light: local files, one plain-text editor, nothing waiting on the network. Notion is slow because of its block model and server sync, not because of Electron.
- Pitch: see section 0.
- Comparison with SilverBullet, the closest open-source project: it needs a server; this needs nothing to host.
- What I cut and why (see Out of scope).

## Change log
- 13 Dec 2026 (Notion importer decisions): agreed to build Notion importer first (supporting both HTML and Markdown `.zip` exports, importing into a new `Imported from Notion` folder, approved `fflate` npm dependency) so real Notion notes can be tested before the `0.2.0` editor polish pass (lightweight text menu + hiding `- ` on checkboxes).
- 13 Dec 2026 (V2 release scope & V3 split): V2 ends after task 046 (images & attachments) + task 047 (V2 `0.2.0` polish and release builds). Moved Google Drive, web version, and Notion importer to **V3 (not planned yet)**.
- 13 Dec 2026 (images & attachments + merge rule): agreed `<Page>/.assets/<file>` for page images and attachments (linked with relative URI-encoded paths, preserving v1's ignore rule for unrelated non-`.md` files) and a 10 MB per-file size limit. Updated `AGENTS.md` so agents may merge when the user explicitly asks (still never unprompted).
- 7 Dec 2026 (page links and duplicate): agreed `[[Page links]]` rules: full path stored in `.md` (`[[Work/Week 2]]` or `[[Work/Week 2|label]]`), short title/label shown when the cursor is outside, **Copy link** in the note menu plus `[[` inline picker, click popup (**Open**/**Create page** · **Edit** · **Remove link**) and `Ctrl+click` direct open. Duplicate asks **This page only** vs **With N sub-pages** when a page has children (converting internal subtree links when sub-pages are included).
- 7 Dec 2026 (V2 scope): V2 trimmed to 7 features, in order: duplicate page + copy as formatted text, `[[Page links]]`, page history, images and attachments, Notion importer, web version + demo, Google sign-in + Drive. Spell check, agent access, Android capture tile, share-into-app, settings screen, in-app updates, better onboarding and token-free GitHub sign-in moved to the Wishlist. Two roles from now on: Claude (Antigravity) plans, writes tasks and tests, and reviews; Gemini (Antigravity) implements. Only the user merges.
- 6 Dec 2026 (migration): Notion migration is secondary: only a few main pages, after v1 works. Roadmap to v1 in `tasks/ROADMAP.md`.
- 5 Dec 2026 (folders): a folder with pages inside but no matching .md gets an empty one created automatically, so the tree only ever shows notes. Folders with no pages inside are ignored. Wrote task 004 (page store).
- 5 Dec 2026 (stage 1 starts): existing-notes detection agreed. Control characters added to forbidden name characters. Wrote task 002 (project skeleton) and task 003 (page name rules) with their tests.
- 5 Dec 2026 (welcome screen): agreed device-only / GitHub / Google hidden, switching as a new account with import, greyed-out offline options with reasons, second-device trigger on connecting to an account with notes. Proposed: detection by a `.notes-editor/settings.json` marker in the repo, plus per-device entries.
- 5 Dec 2026 (open items): added the welcome and sign-in screen (device only / GitHub / Google later) as a design item, and Notion migration as a separate discussion; import scripts stay local for now.
- 5 Dec 2026 (provider): v1 uses GitHub (token + guided setup); the sync engine is provider-agnostic. Google sign-in, the second-device trigger and Google Drive as a second provider go to V2 after research on Drive limits. Real Notion export scanned: 201 pages, 6 levels, 13.9 MB (97% images), 2,011 checkboxes, toggles lost in the Markdown export.
- 5 Dec 2026 (small items): agreed local builds, unsigned installer + APK, web limits in the README, tree keyboard navigation, Ctrl+/ cheat sheet, no date format setting, no tracking, English-only interface, encryption out of scope. Sign-in and storage provider (GitHub token vs GitHub sign-in vs Google Drive) still open.
- 5 Dec 2026 (stage 0, phone): checks 1, 3, 4, 5, 6, 7, 9 and 10 passed on Android (Gboard Vietnamese, no lag on 500 lines, toolbar above the keyboard, token survives restart, GitHub write finishes after leaving the app, reminder notification). With the Windows results, the gate passes: Tauri 2 + CodeMirror 6 confirmed. Task 001 done.
- 5 Dec 2026 (agents): agent access through the notes repo (coding agents, assistants with their own token, `NOTES-FORMAT.md`) goes to V2 with a clear privacy warning. A built-in MCP agent tool goes on the Wishlist.
- 5 Dec 2026 (stage 0, Windows): checks 2, 5, 6 and 7 passed, and the notification works. Check 8 failed: CodeMirror gets no spell-check marks in WebView2 (Chromium 152); a plain text box does. Spell check moved to V2. Review approval stays a PR comment on one account (no bot account) until the repo is public.
- 5 Dec 2026: stage 0 gained checks 9 (leaving the app on Android) and 10 (reminder notification). Wrote task 001 (stage 0 gate app).
- 4 Dec 2026 (workflow): agreed the task exchange. Claude writes `tasks/NNN-*.md` and the tests. The user says "Do task NNN" in Antigravity, which works on branch `task-NNN` and opens a pull request with screenshots. The user checks the look and says "Review task NNN" to Claude, who reviews on GitHub. Only the user merges, and only one model works at a time. The rules are in `AGENTS.md` and the template in `tasks/TEMPLATE.md`.
- 4 Dec 2026 (interface): agreed React + TypeScript with a thin Rust layer, and the interface workflow (Claude writes specs, the implementer builds and screenshots, the user reviews the look).
- 4 Dec 2026 (sync timing): sync also runs when leaving the app on Android and before closing on Windows. Added an Android reminder notification for changes that didn't sync. True background sync goes on the Wishlist.
- 4 Dec 2026 (sync): agreed the REST API (not real git in the app) and the sync design (last-synced commit and file SHAs, one commit per sync via the Git Data API, retry if the branch moved). Added automatic merge for changes on different lines to v1; the conflict prompt only appears when the same lines changed.
- 4 Dec 2026 (framework): agreed Tauri 2 and CodeMirror 6, the platform-layer rule, stage 0 as a gate with 8 pass criteria, Android fallbacks, and a native Mac app on the Wishlist. Android tools move to the start of setup.
- 4 Dec 2026 (later): added section 0 (lightweight principle, edge over Obsidian and Notion, pitch, why plain .md). Added instant capture (Windows in v1, Android tile in V2) and a public Notion importer replacing the private migration script (V2, after images). Native Mac app on the Wishlist (Proposed).
- 4 Dec 2026: toggle peeks remembered per device in v1 (Notion-like). Added to v1: move list item with children, natural sort, trash (30 days), search opens at the match, reopen where you left off, insert date, spell check, sync log. Proposed: tree keyboard navigation, shortcut cheat sheet, date format setting, no analytics, English-only interface, encryption out of scope. Added V2, Wishlist and Out of scope items.
- 1 Dec 2026 (later): folded in the cross-review (Google Doc "Revised Requirements, Draft v2"). Added sync triggers and status states, one commit per sync, structural conflicts, security rules, more name rules with a 255-byte limit (trimmed), long-path support with no depth limit, autosave, rich-text paste, accent-free search, Android menu, performance targets. Moved the web version, images (now planned) and migration (after images) to V2. Browser-safe shortcuts everywhere. Kept custom shortcuts and Replace in v1. Android storage agreed as app-private. Toggle default state stored in the file; peeking behaviour Proposed.
- 1 Dec 2026: requirements settled (see `PLAN-REVIEW.md` section 7 for the Notion findings). Added nested pages, toggle blocks, checkboxes, editable links, page name rules (NFC), configurable shortcuts, bring-your-own notes repo with a template repo, settings split between repo and device. Size target relaxed. Tabs moved to the wishlist. Obsidian compatibility made optional. Migration moved to V2. Folded in the Handoff decisions (Windows development, build workflow).
- 30 Nov 2026: development moved to Windows. Plan moved from `C:\Claude\Shared` into this repo.
- 30 Nov 2026: created from the first planning discussion. Dropped browser-only as the main approach.
