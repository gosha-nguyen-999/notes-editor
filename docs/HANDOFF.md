# Notes Editor: Session Handoff

Written 30 Nov 2026 at the end of the planning session in WSL Claude Code. The next session runs in Claude Code on Windows (PowerShell). Read this first, then `Decisions.md` in this folder.

## The project

A light personal notes editor, built as visible "builder" proof for the job search. Notion is too heavy for personal notes. Single user, plain markdown, synced through my own GitHub repo. The original plan doc is on Google Drive ("Notes Editor Build Plan.md"), but `Decisions.md` replaces it.

`Decisions.md` (this folder) is the **master plan**. It holds what is Agreed, Proposed and Open, the stages, risks and README notes. Update it there; don't create copies.

## Agreed in discussion (most already in Decisions.md)

- Native apps for **Windows and Android**, a web version as fallback for Mac and anything else. Browser-only / PWA as the main approach was rejected.
- Proposed stack: Tauri 2, TypeScript, CodeMirror 6. Notes are real .md files locally, synced to GitHub. A storage layer from day one so the web version stays cheap.
- Editor: fold by heading and list, list indentation, markdown styling with dimmed symbols. Tabs: up to 8 on Windows, none on Android, plus a quick switcher.

## Decided after Decisions.md was written (add these to it)

**Development moves to Windows.**
- Claude Code runs natively in PowerShell, so no WSL bridging.
- Windows builds of the Tauri app must happen on Windows anyway.
- Proposed repo location: `C:\Projects\notes-editor`, outside the Obsidian vault, because dependency folders would slow Obsidian. **Not yet confirmed**, and it is outside `C:\Claude`, so ask before creating or touching it (see `C:\Claude\CLAUDE.md` access rules).
- Add a `.gitattributes` for line endings and use Windows git only.
- One-time Windows setup still needed: Node.js LTS, Rust via rustup (MSVC toolchain), Visual Studio Build Tools ("Desktop development with C++"), Git for Windows. WebView2 is built in. Android Studio comes later, for stage 2.

**Cost-conscious build workflow.**
- Claude (Opus) plans, writes task files and tests, and reviews only the risky parts: sync engine, conflict handling, storage layer.
- An implementer model writes the code from task files (`tasks/NNN-name.md` in the repo) with tests written first as the contract, and must not edit `tests/`.
- Keep tasks small and start new sessions often. Don't switch models mid-session, because it throws away the prompt cache.
- Implementer options:
  1. **Gemini 4 Neon through Antigravity.** I have Google subscription access, so this means no per-token cost. Gemini CLI with "Sign in with Google" no longer works for individuals: the error says to migrate to Antigravity. **Still to check:** whether Gemini 4 Neon appears in Antigravity's model picker.
  2. **Claude Sonnet** in its own Claude Code session at medium effort, using `/clear` between tasks. Fallback if Gemini limits are hit or it gets stuck.
- Rough prices per 1M tokens (input / output): Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Gemini 4 Neon $3 / $15 via API (but covered by my subscription in Antigravity).

**Where things live.**
- Plan: `C:\Claude\Shared\Notes Editor\` (this folder).
- Code, tests, task files: the repo.
- `C:\Claude\Shared` is a Windows network share (`\\GAME-PC\Shared`, user `Remote`, edit rights), opened as its own Obsidian vault on my other PC. Only put things here that are fine to see from there.

## User preferences to keep

- **Cost conscious.** Keep token use low. If delegating to a subagent, use Sonnet at medium effort, one at a time.
- Discuss and settle the plan before building. Don't assume decisions that weren't made. A suggestion I didn't ask for was once taken as decided, and I pushed back.
- Explain the trade-offs, then give one recommendation.
- File access rules are in `C:\Claude\CLAUDE.md`. `C:\Claude` has full access. Ask before touching anything else on `C:\`.

## Loose ends

- A Google Doc "Notes Editor: Decisions" and its "Notes Editor" folder were created in Google Drive under "Claude". They are no longer needed: ask whether to trash them.
- Open decisions in `Decisions.md` (REST API vs git, token vs OAuth, interface framework, Android folder, Obsidian compatibility, builds, distribution).
- Next steps:
  1. Confirm the repo location.
  2. Install the Windows toolchain.
  3. Check Neon in Antigravity.
  4. Review the plan again.
  5. Write the repo skeleton (`AGENTS.md` or `CLAUDE.md`, `tasks/` template, `.gitattributes`) and the first task batch.
