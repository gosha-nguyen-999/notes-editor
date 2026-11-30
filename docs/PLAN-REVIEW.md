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

Notion was checked on 30 Nov–1 Dec 2026. The page tree came from search listings, without opening pages. Features and links come from a **sample of 12 pages** across old and recent areas: Personal Todo, Task list (Envato), Gosha – Bart, Vibe coding, About myself, Learning topics, Pricing 101, Keyword relevance, Dz notes, Housing in Aus, Designer interview questions template, Quotes.

1. **Data size** (from Notion)
   - At least ~340 pages and databases found. Search caps each call at 50 results, so the real total is probably 350–450. About 95% sit under one root page, "For me". The biggest areas are interview prep (Ôn luyện), Design.com prompts (~60 pages), Personal Todo, Hiring and Envato.
   - Nesting: usually 3–5 levels. The deepest is 8: For me / Ôn luyện / Companies / Envato / Archive / Lead PM… / Engineering team questions / Question from the team.
   - Length (sample): from 0 lines (an index page) to about 500 lines (Task list and Personal Todo, both long, ever-growing checklists). Typical: 100–250 lines.
   - Verdict: simple in-app search and full-tree sync are enough.

2. **Notion features used** (from Notion, sample of 12)
   - Checkboxes: 5/12, and they're the core of the two most-used pages, with hundreds of items nested up to 5 levels. **Toggling a checkbox (by click or shortcut) is missing from the plan and should be in v1.**
   - Nested lists 6/12, headings 4/12, external links 11/12, dividers about 6/12, emoji page icons 6/12.
   - Rare: tables 2/12 (one is already markdown), code block 1/12, image 1/12, link previews 1/12, quote 1/12, strikethrough 1/12.
   - Not seen: toggles, callouts.
   - Databases: none in the sample. About 15 exist in the tree, all from 2022–2024 (hiring pipelines, freelance pricing), and none since. Dropping them is fine.
   - Suggested handling: tables as plain markdown; images left out of v1, as planned; icons dropped, or kept as an emoji at the start of the title.

3. **Links between pages** (from Notion)
   - Rare. The sample has 5 links to other Notion pages, all in two to-do pages (Personal Todo, Task list) and pointing at 1:1 meeting pages. I checked 6 of the most-used pages: none has any page linking to it.
   - External links are everywhere (11/12), including non-web links such as `slack://`.
   - Verdict: `[[Page name]]` links and updating links on rename/move can wait until after v1. Clickable external links are needed in v1.

4. **Sync status** (from me): one overall status only, not one per page. Conflicts are still shown on the page concerned.

5. **History** (from me): GitHub's own history on github.com is enough. In-app history is a separate feature for later.

6. **Obsidian compatibility** (from me): optional, nice to have. It shouldn't block design choices, since the editor itself replaces Obsidian for these notes. This changes the recommendation in section 3, Open decisions ("Keep compatible").

7. **Look and feel** (from me): light mode only in v1. Android: current phone is on Android 16, the older phone on Android 12, so **the minimum is Android 12**.

8. **Migration** (from Notion, recommendation)
   - Active content is a small part of the total. Pages edited in 2026 sit mostly in four areas: Envato, Personal Todo, Jobseeking, Ôn luyện.
   - Suggestion: move those active areas over by script during stage 1. Leave the old areas in Notion (Hiring 2022, Freelance/Rezza, the Evernote import, VCT, Design.com prompts), or bulk-export them later.
   - Cleanup the script needs to do: Notion to-dos that contain child items, many empty checkboxes and blank paragraphs, emoji icons, links stored as full Notion web addresses, and titles that make bad file names (see below).

9. **Google Drive leftovers** (from me): yes, trash the Google Doc "Notes Editor: Decisions" and its folder. The repo's `docs/` is the only source from now on.

10. **Notion sampling** (from Notion): done as asked. The page count and depth come from the tree listing only; features and links come from the 12-page sample above.

**Not covered by the plan, but my Notion use needs it** (from Notion)
- **Checkbox toggling** (see 2): click or shortcut to tick an item. Possibly a "hide done items" option too.
- **Turning titles into file names:**
  - Vietnamese letters (Ôn luyện, Chúc Tết): the same letter can be stored in two Unicode forms, so pick one form and use it everywhere, or Windows, Android and GitHub may treat one name as two files.
  - `/` in titles ("Product Execution / Metrics", "X/n (thử máu)").
  - Trailing dots or spaces, which Windows strips ("Synonyms.", "Quotes⭐ ").
  - Untitled pages (4 at the top level).
  - Names that differ only in capital letters, which Windows treats as the same file.
  - The page should keep its real title even when the file name has to differ.
- **Private data:** at least one sampled page holds what looks like a password. The notes repo must be private, and the web demo must never be pointed at the real notes repo or use its token.
- **Long, wrapping URLs** (Facebook, Slack, Google) in list items should stay readable, for example by shortening how they're displayed.
