# Roadmap to v1

Claude keeps this list. One task at a time; each task file is written after the previous one is merged. Order can change. Look and feel can be adjusted later.

## Done
001 Stage 0 gate · 002 Project skeleton · 003 Page names · 004 Page store · 005 Real files · 006 Page tree · 007 Editor with autosave

## In progress
008 Create, rename, delete pages

## Pages and navigation
- 009 Trash: deleted pages kept 30 days, restore (replaces permanent delete)
- 010 Move to… (page picker), blocked into itself, clash error
- 011 Device state: reopen the last page at the same place, remember expanded pages (app data folder, not the repo)
- 012 Quick switcher (Ctrl+P) and recent pages
- 013 Search all pages (Ctrl+Shift+F, accent-insensitive), opens at the match with next / previous
- 014 Back / forward (Alt+[ / Alt+])

## Editor
- 015 Markdown styling with dimmed symbols
- 016 Lists: nested bullets, numbers, checkboxes; Enter continues, Tab / Shift+Tab, Backspace
- 017 Checkboxes: click or Ctrl+Enter, ticked items struck through
- 018 Formatting shortcuts: bold / italic / strike, headings, list types, Alt+D date, Alt+↑/↓ moves an item with its children
- 019 Folding by heading and list item, remembered per device
- 020 Toggle blocks, part 1: `<details>` shown as a ▶ line, peeking remembered per device
- 021 Toggle blocks, part 2: wrap selection, remove toggle, default open / closed, nesting
- 022 Links: Open · Edit · Copy, Ctrl+K, paste URL over text, short display of long URLs
- 023 Paste formatted text as markdown; Ctrl+Shift+V plain
- 024 Find and replace (Ctrl+F / Ctrl+H)
- 025 Android toolbar above the keyboard

## App
- 026 Settings file and custom shortcuts with clash check; cheat sheet (Ctrl+/)
- 027 Windows: choose the notes folder; long-path warning
- 028 Instant capture (Windows global shortcut → Inbox)

## Sync (GitHub)
- 029 Welcome screen (this device only / GitHub), token setup guide, secure token storage
- 030 Sync engine, part 1: sync state and change detection (tested against a fake GitHub)
- 031 Sync engine, part 2: GitHub client, one commit per sync with retry, first download
- 032 Three-way automatic merge and conflict detection
- 033 Conflict screen: keep mine / take theirs / keep both; structural conflicts
- 034 Sync triggers, status, sync log; wait before closing on Windows (also covers a failed save)
- 035 Android: sync when leaving the app, reminder notification
- 036 Second device: detection marker, device entries, merge / import / discard local notes

## Release
- 037 Template repo (`notes-template`) and README
- 038 Polish (Android status bar colour etc.), performance check at full scale, Windows installer and release APK
