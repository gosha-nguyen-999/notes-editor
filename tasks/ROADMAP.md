# Roadmap

Claude (planner and reviewer) keeps this list. One task at a time; each task file is written after the previous one is merged. Order can change. Look and feel can be adjusted later.

## Done
001 Stage 0 gate · 002 Project skeleton · 003 Page names · 004 Page store · 005 Real files · 006 Page tree · 007 Editor with autosave · 008 Create, rename, delete · 009 Trash · 010 Move to… · 011 Device state · 012 Quick switcher · 013 Search · 014 Back / forward · 015 Markdown styling · 016 Lists · 017 Checkboxes · 018 Formatting shortcuts · 019 Folding · 020 Toggle blocks 1 · 021 Toggle blocks 2 · 022 Links · 023 Paste formatted text · 024 Find and replace · 025 Android toolbar · 026 Settings and shortcuts · 027 Notes folder and long paths · 028 Instant capture · 029 Welcome screen and GitHub setup · 030 Sync state and change detection · 031 GitHub client and sync run · 032 Three-way automatic merge · 033 Conflict screen · 034 Sync triggers, status, sync log · 035 Android sync on leave and reminder · 036 Second device · 037 Template repo and README · 038 Polish, performance check, release builds

## v1 complete (2026-12-06)
All v1 tasks are merged. Release builds: Windows NSIS installer and signed Android APK (see PR #38).

## V2
Features 1–4 from `docs/DECISIONS.md` section 2, ending with the V2 (`0.2.0`) polish & release build (task 047).

| # | Feature | Tasks | Status |
|---|---|---|---|
| 1 | Duplicate page + copy page out as formatted text | 039 Duplicate page · 040 Copy as formatted text | Done |
| 2 | `[[Page links]]`, kept correct on rename and move | 041 `[[Page links]]` core & duplicate options · 042 `[[Page links]]` editor & formatted copy | Done |
| 3 | Page history (read-only, from GitHub commits) | 043 Page history | Done |
| 4 | Images and attachments (images first; size limit) | 044 Binary files, page asset storage & binary GitHub sync · 045 Images in the editor · 046 Other attachments | Done |
| – | V2 polish & release builds (`0.2.0`) | 047 V2 polish & release builds | Done |

## V2 complete (2026-12-13)
All V2 tasks (039–047) are merged. Release builds (`0.2.0`): Windows NSIS installer (1.99 MB) and signed Android `aarch64` APK (6.48 MB) (see PR #47). All items from the previous "Later" list are fixed.

## V3
| # | Feature | Tasks | Status |
|---|---|---|---|
| 5 | Notion importer (HTML + Markdown `.zip`, `fflate`) | 048 Notion importer core · 049 Notion importer UI | Done |
| – | Editor polish (`0.2.0` feedback + Notion polish) | 050 Clean checkboxes, text menu & `/` slash menu, Notion polish | Done |
| 6 | Google sign-in + Google Drive (not planned yet; prototype task first) | – | |
| 7 | Web version + public demo (not planned yet; prototype task first) | – | |

## Later / Collected feedback (for Task 051)
1. **Tab indentation (`\t`) instead of spaces** for lists & checklists (editor `lists.ts` + Notion importer converting space-indented nested lists to `\t`, while remaining backwards-compatible with existing space-indented notes) so the cursor never lands mid-spaces.
2. **Proper Search screen / modal** (~680px centered overlay on desktop, full-screen on mobile) replacing the cramped 240px sidebar search panel, plus a visible **`🔍 Search`** button at the top of the sidebar on both desktop and mobile, full readable page titles, breadcrumb paths underneath, recent pages when empty, and clean snippets (stripping raw Markdown link URLs like `](https://...)`).
3. **Clean live-preview web links:** hide `[` and `](url)` on external links when the cursor isn't inside the link (matching `[[Page links]]`), revealing raw Markdown only while editing.
4. **Clean live-preview images:** hide the raw `![](.../.assets/...)` text line when an image renders, and after pasting/inserting an image place the cursor on a new line below it so you don't see `![](.../.assets/image.png)` right above the pasted image.

