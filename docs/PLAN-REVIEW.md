# Notes Editor: Plan Review

Written 30 Nov 2026. This file brings together the whole plan, from requirements and decisions to open questions, for discussion with a model that can see my Notion workspace. My current notes are in Notion, so the answers should be based on how I actually use it.

Sources: `DECISIONS.md` (master plan), `HANDOFF.md` (decisions made after it), both in this `docs/` folder, and the requirements discussion on 30 Nov 2026. Nothing here replaces `DECISIONS.md`; answers get folded into it afterwards.

This file lives in the private GitHub repo `gosha-nguyen-999/notes-editor`, under `docs/`. To answer, write in section 7 and commit, or send the answers back to the planning session.

Status values:
- **Agreed:** settled in discussion.
- **Proposed:** recommended but not confirmed.
- **Open:** a choice still to make.
- **Question:** needs input, often from Notion.

---

## 1. Purpose

- A light personal notes editor, because Notion is too heavy for personal notes.
- Public proof that I build and ship my own tools, for the job search.

## 2. Requirements

### Users and platforms (Agreed)
- Single user (me).
- Native apps for Windows and Android. A web version as the fallback for Mac and other machines, which also serves as a CV demo link.

### Notes and storage (Agreed)
- Notes are plain markdown (.md) files.
- On Windows and Android they are real files in a local folder: instant to open and save, and usable offline and without the app.
- Fold state is stored on each device, not in the note file.

### Nested pages (Agreed 30 Nov)
- A page can have child pages, with no depth limit.
- On disk, the children of `X.md` live in a folder `X/` beside it. Only pages are visible; folders are just how they're stored. A folder appears with the first child and is removed with the last.
- The sidebar shows a page tree, with a breadcrumb above the open page.
- Create, rename, move ("Move to…" command) and delete pages. Deleting a page deletes its children after a warning.
- Pages are sorted alphabetically. Two pages may have the same name in different places.
- Every rename, move or delete is one commit on GitHub.
- On Android the tree is a full screen; the back button or the breadcrumb goes up a level.

### Sync (Agreed)
- My own GitHub repo holds the shared copy that all devices sync with.
- No note is lost: every local change is kept until GitHub confirms it.
- If the same note changed on two devices, I choose "keep mine", "take theirs" or "keep both".
- GitHub history stays readable, so commits are batched.

### Editing (Agreed)
- Fold by heading and by nested list item.
- Tab and Shift+Tab indent and outdent lists, and Enter continues a list.
- Markdown styling (large headings, bold, monospaced code) with the symbols dimmed.

### Navigation (Agreed 30 Nov)
- v1: the page tree, the Ctrl+P quick switcher, a recent notes list, and search across all notes.
- Tabs are a wishlist item, not in v1. When added, the target is 5–6 open tabs.

### Quick capture (Agreed)
- A new-note button in the app.

### Non-functional
- Light and fast, with nothing waiting on the network. **App size: a few dozen MB is fine** (changed 30 Nov from about 10 MB).
- Works offline.
- Cheap to build: a low token budget and small tasks.

### Out of scope (Agreed)
Collaboration, real-time sync, Notion-style blocks, databases, page properties, embeds, drag handles, plugins, AI features. Nested pages were removed from this list on 30 Nov.

---

## 3. Technical plan

### Agreed
- **Storage layer:** the editor never touches files or GitHub directly. It calls one interface, with one implementation for the apps (real files) and one for the web (the browser database). Operations: `listTree`, `read`, `write`, `createPage`, `rename`, `move`, `delete`, `sync`.
- **Development on Windows:** Claude Code runs in PowerShell, with no WSL. Windows git only, plus a `.gitattributes` for line endings.
- **Plan location (changed 30 Nov):** the repo's `docs/` folder. Code, tests and task files go in the same repo.
- **Repo:** private GitHub repo `gosha-nguyen-999/notes-editor`, cloned at `C:\Claude\notes-editor` (Agreed 30 Nov). Private for now; made public once there is something to show, after checking the planning files.

### Proposed
| Area | Proposal | Trade-off |
|---|---|---|
| App framework | Tauri 2 for Windows and Android. | Android support is newer and rougher. Flutter is safer on Android but has no editor as good as CodeMirror. Now that size is relaxed, Flutter is a real fallback if Tauri fails on Android. |
| Editor | CodeMirror 6 with markdown. | Fully hiding markdown symbols (like Obsidian's Live Preview) waits for a later version. |
| Language | TypeScript for the interface and sync. Rust only for file access. | Sync can't run as a native background task without moving it to Rust. |
| When to commit | Save locally within about a second. Commit after 30–60 seconds without typing, when leaving a note, or on manual save. | Up to a minute of edits is on one device only. |
| Conflicts | Keep mine / take theirs / keep both. A side-by-side merge view later. | — |
| Search | In-app search over the local copy. | — |
| Web limits | Syncs only while the tab is open; clearing site data removes the local copy; the token is stored in the browser. | Must be stated plainly in the README. |

### Raised in the 30 Nov review (Proposed)
- **Builds:** Windows and Android build locally on Windows. GitHub Actions later, only for releases and the web demo. This replaces the old "set up Actions early because I work in WSL".
- **Stage 0 Android test:** build a small Tauri test app on Android before any editor work. If it fails, the framework choice changes.
- **Sync design:** keep a record of each file's last-synced version (SHA) to detect conflicts. Push multi-file changes as one commit through GitHub's Git Data API, not one commit per file. Design how deletes and renames sync before writing sync code.
- **Token storage:** the native apps keep the GitHub token in the OS credential store, not in a plain file.

### Open decisions (with recommendations)
| Question | Options | Recommendation |
|---|---|---|
| How the app talks to GitHub | REST API, or real git in the app (isomorphic-git). | REST API, using the sync design above. |
| Sign-in | Fine-grained personal access token, or OAuth device flow. | Token for v1, limited to the notes repo. |
| Interface framework | Plain TypeScript, Svelte or Preact. | Svelte. |
| Android notes folder | App's private storage, or a folder I pick. | App storage for v1. |
| Obsidian compatibility | Keep notes readable in Obsidian, or ignore it. | Keep compatible. |
| Quick capture from other apps | Android "share to" support. | Stage 2. |
| Distribution | Unsigned installer / signed. APK / Play Store. | Unsigned installer and directly installed APK for v1. |
| Images and attachments | Leave out of v1, or support pasting. | Leave out of v1. |

### Build workflow (Agreed, from Handoff)
- Claude (Opus) plans, writes the task files and tests, and reviews the risky parts: sync engine, conflict handling, storage layer.
- An implementer model writes the code from `tasks/NNN-name.md`, with tests written first as the contract. It must not edit `tests/`.
- Small tasks, new sessions often, no model switch mid-session.
- Implementer: Gemini 4 Neon through Antigravity (no per-token cost; still to check that it's in the model picker). Fallback: Claude Sonnet at medium effort.

---

## 4. Stages
0. **Android test (Proposed):** a small Tauri app on my phone.
1. **Windows app:** editor, local files, nested pages, GitHub sync, conflicts, search, quick capture, storage layer. This is the main work.
2. **Android app:** same code, phone layout, recent list, sharing into the app.
3. **Web version:** browser storage, hosted on GitHub Pages as the demo link.

## 5. Risks
- Tauri on Android may need workarounds (hence stage 0).
- The Android build setup (SDK, NDK, signing) takes time.
- Sync bugs can lose notes: keep local changes until confirmed, and test conflicts on purpose.
- Nested pages make renames and moves touch many files, so they must be one commit and must survive a conflict.

---

## 6. Questions (need answers, several from Notion)

1. **Data size.** How many pages are there, how long is a typical page, and how deep does the nesting go? *Decides whether simple search and full-tree sync are enough.*
2. **Notion features I actually use.** Images, tables, toggles, callouts, checkboxes, databases, page properties, embeds? *Each one I really use needs a markdown equivalent or a conscious drop.*
3. **Links between pages.** Do my notes link to each other often? *If so, `[[Page name]]` links go in v1, and rename or move must update them.*
4. **Sync status.** Should each page show synced / waiting / conflict? *Recommendation: yes, per page plus one overall status.*
5. **History.** Is GitHub history enough, or do I want earlier versions in the app? *Recommendation: GitHub for v1.*
6. **Obsidian compatibility.** Must notes stay readable in my Obsidian vault? *Recommendation: yes.*
7. **Look and feel.** Do I want dark mode? What is the minimum Android version (my phone's)?
8. **Migration.** Should my Notion notes be moved in, and in v1 or later? *A Notion markdown export would need cleaning to fit the `X.md` plus `X/` layout.*
9. **Google Drive leftovers.** Should the Google Doc "Notes Editor: Decisions" and its folder be trashed?
10. **Notion sampling.** Take page count and nesting depth from the page tree listing (no need to read pages). Sample 10–15 pages for the feature and link questions.

## 7. Answers

(Add the answers here, then bring them back to the planning session.)
