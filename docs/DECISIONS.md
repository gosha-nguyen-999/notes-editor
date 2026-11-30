# Notes Editor: Decisions

Last updated 30 Nov 2026. This file tracks what has been agreed for the notes editor side project and what is still open. The goal is unchanged: a light personal notes tool that shows I build and ship my own tools. Notion is too heavy for personal notes, so this is single user, plain markdown, synced through my own GitHub repo.

Status values: **Agreed** means settled in discussion. **Proposed** means recommended but not yet confirmed. **Open** means a choice still to make.

## Agreed

| Area | Decision | Why |
|---|---|---|
| Platforms | Native apps for Windows and Android. A web version as the fallback for Mac and anything else. | Windows and Android are where I take notes. The web version covers other machines at little extra cost and gives a clickable demo link for the CV. |
| Not browser-only | The original plan (static web app installed as a PWA) is dropped as the main approach. | Browser storage is less durable than real files, there is no background sync, and it cannot work with files on disk. |
| Where notes live | Windows and Android: real .md files in a local folder. Web: the browser's built-in database. GitHub holds the shared copy that all devices sync with. | Opening and saving are instant and work offline. The files stay usable without the app. |
| Storage layer | The editor never touches files or GitHub directly. It calls one small interface (list, read, write, sync), with one implementation for the apps and one for the web. | Keeps the web fallback cheap. Adding it later would mean rewriting a lot. |
| Editor features | Fold by heading and by nested list item, Tab and Shift+Tab to indent lists, Enter continues a list, markdown styling (large headings, bold, monospaced code) with syntax symbols dimmed. | Covers collapsible, indented, styled notes without Notion's block model. |
| Collapse state | Stored locally on each device, not in the note file. | Otherwise every fold or unfold changes the file and creates a commit. |
| Out of scope | Collaboration, real-time sync, Notion-style blocks, databases, page properties, embeds, drag handles, nested pages (folders are enough), plugins, AI features. | These are what make Notion heavy. They go in the README under what I deliberately cut. |
| Decision log format | This markdown file in `C:\Claude` is the master. No Google Doc. | Much cheaper to iterate on, and it can move into the project repo as `DECISIONS.md`. |

## Proposed

| Area | Proposal | Why | Trade-off |
|---|---|---|---|
| App framework | Tauri 2 for Windows and Android. | About 10MB, lighter than Electron apps like Obsidian and Notion. One codebase for both platforms, and the same interface code can run as the web version. | Android support in Tauri is newer and rougher. Flutter is safer on Android but has no good equivalent of CodeMirror, so the editor would take much longer. |
| Editor | CodeMirror 6 with markdown support. | Folding, list indentation and styling are mostly ready-made. Fast on long notes because it only renders what is on screen. Obsidian uses it too. | Hiding markdown symbols entirely (like Obsidian's Live Preview) is real work, so it waits for a later version. |
| Language | TypeScript for the interface and sync logic. Rust only for the file access Tauri already provides. | The same sync code runs in the apps and the web version, and very little Rust is needed. | Sync can't run as a native background task until it is moved or bridged to Rust. |
| When to commit | Save to the local file within about a second of typing. Commit to GitHub after 30 to 60 seconds without typing, when leaving a note, or on manual save. | Keeps GitHub history readable and stays under GitHub's limit on rapid writes (about 80 a minute, 500 an hour). | Up to a minute of edits exists only on one device before it syncs. |
| Conflicts | When the same note changed on two devices, show "keep mine / take theirs / keep both". | GitHub rejects a save if the file changed since the last sync, so this must be handled. Also a good design story for interviews. | A side-by-side merge view is nicer but more work. Later. |
| Search | Search all notes in the app, using the local copy. | "Find" is part of the core use case but was missing from the original must-haves. GitHub's search is slow to index new changes and heavily rate-limited. | None worth noting for a personal collection. |
| Tabs | Windows: up to 8 open tabs; opening a ninth closes the least recently used unless pinned. Android: no tabs, a recent notes list instead. Both: a Ctrl+P quick switcher. | Tabs are cheap for performance, so the limit is about clutter. The quick switcher may make tabs unnecessary. | Option to skip tabs in v1 and ship only the quick switcher and recent list. |
| Web version limits | Accept a lesser web version: syncs only while the tab is open, clearing site data removes its local copy, token stored in the browser. | Meant for occasional use. GitHub always has the real copy. | Say so plainly in the README. |

## Open

| Question | Options | Recommendation |
|---|---|---|
| How the app talks to GitHub | GitHub's REST API, or real git inside the app (for example isomorphic-git). | REST API. Simpler and works the same in the apps and on the web. Real git is heavy on Android and in the browser. |
| Sign-in to GitHub | Fine-grained personal access token pasted into the app, or proper GitHub sign-in (OAuth device flow). | Token for v1, limited to the notes repo with contents read/write only. Proper sign-in later if anyone else uses it. |
| Interface framework | Plain TypeScript, Svelte, or Preact. | Svelte or plain TypeScript. Avoid React plus a UI kit. |
| Android notes folder | The app's own private storage, or a folder I pick (visible to other apps). | App storage for v1. Android folder permissions are fiddly. |
| Obsidian compatibility | Keep notes readable by Obsidian (plain markdown, `[[wikilinks]]`, same folder layout), or ignore it. | Keep it compatible. Works alongside my Obsidian vault and answers "why not just use Obsidian?". |
| Quick capture | New-note button in the app only, or also sharing text in from other Android apps. | In-app button first. Sharing from other apps in stage 2. |
| Where builds happen | Windows side of this machine, or GitHub Actions building every platform. | Set up GitHub Actions early. I work in WSL, and Windows builds are easiest on Windows or in Actions. |
| Distribution | Windows: unsigned installer (SmartScreen warning) or a paid code-signing certificate. Android: APK installed directly, or a Play Store listing (US$25 once). | Unsigned installer and a directly installed APK for v1. Revisit if others use it. |
| Images and attachments | Leave out of v1, or support pasting images. | Leave out of v1. |

## Stages

1. **Windows app.** Editor, local files, GitHub sync, conflict handling, search, quick capture, the storage layer. This is the main work.
2. **Android app.** Same code, a phone layout, the recent notes list, sharing into the app.
3. **Web version.** Same interface with browser storage, hosted on GitHub Pages as the live demo link.

The original "one weekend" estimate no longer fits. Stage 1 is the real effort. Stages 2 and 3 are mostly packaging and adjustment, as long as the storage layer exists from the start.

## Risks

- Tauri on Android may need workarounds. Build a small test app on Android early, before investing in the editor.
- Android build setup (SDK, NDK, signing) takes time on first use.
- Sync bugs can lose notes. Keep every local change until it is confirmed on GitHub, and test conflicts on purpose.

## README and interview notes

- The problem: Notion is too heavy for personal notes.
- Why it feels light: local files, one plain-text editor, nothing waiting on the network. Notion is slow because of its block model and server sync, not because it runs on Electron (Obsidian does too).
- One-line pitch: local-first like Obsidian, synced through git, about 10MB.
- Comparison with SilverBullet, the closest open-source project: it needs a server I run myself, while this needs nothing to host.
- What I cut and why (see Agreed, out of scope).

## Change log

- 30 Nov 2026 (later): development moves to Windows (Claude Code in PowerShell). Build workflow and implementer options are recorded in `Handoff.md`; fold them into this file.
- 30 Nov 2026: created from the first planning discussion. Dropped browser-only as the main approach. Agreed on Windows and Android with a web fallback. Moved the master copy from Google Docs to this file.
