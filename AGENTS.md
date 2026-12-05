# Instructions for the implementer

You are the implementer on this project. Claude Code plans the work, writes the task files and tests, and reviews your pull requests. The user starts each step and reviews how things look. Read this file before every task.

## The project
A light personal notes editor: plain markdown files with nested pages, synced to the user's own GitHub repo. Windows and Android apps in v1; a web version later.
- **Stack:** Tauri 2, React with TypeScript, CodeMirror 6. Rust only for the thin native layer (files, token storage, long paths).
- **Plan:** `docs/DECISIONS.md` is the master plan. Read the parts your task points to. Never edit it.
- **Guiding principle:** lightweight first. Add nothing the task doesn't ask for: no extra features, screens, settings or dependencies.

## How a task works
1. The user says "Do task NNN". Open `tasks/NNN-*.md` and read all of it.
2. If anything is unclear or seems wrong, **stop and ask** before writing code. Don't guess.
3. Create a branch `task-NNN` from an up-to-date `main`. Set the task's status to `In progress`.
4. Run the task's tests first and confirm they fail, then write code until they pass. Run the whole test suite before you finish.
5. For any screen change, open the app and take screenshots. Save them in `tasks/screenshots/NNN/`.
6. Tick the "Done when" checklist in the task file, set the status to `In review`, then commit, push and open a pull request to `main`. Use the description format below.
7. When the user says "Fix the review comments on NNN", read the comments on the pull request, fix them on the same branch, and push.

Merge a pull request per user's command/approval or having 1 other agent's approval.

## Hard rules
- Tests for a later task may already be in `tests/` and fail. That's expected: only your task's tests (and every test that passed before) must pass.
- **Never edit anything in `tests/` or `src-tauri/tests/`.** If a test looks wrong, say so in the pull request or ask. Don't change it.
- **The interface never calls Tauri directly.** All native calls (files, token, paths) go through the storage and platform layer in `src/platform/`.
- **Notes are private.** Never use a real notes repo or a real token in code, tests, screenshots or logs. Use the test fixtures. Never log a token.
- **No new dependencies** unless the task allows them. If one is really needed, ask first.
- **Stay inside the task.** Note anything else you spot under "Notes for review", but don't fix it.
- Small commits with clear messages. Line endings are LF (`.gitattributes` handles this).

## Environment
- Windows 11. The shell is PowerShell; use its syntax.
- Install: `npm install`
- Run (Windows): `npm run dev`
- Test: `npm test` (single file: `npx vitest run tests/<name>.test.ts`)
- Test Rust: `npm run test:rust`
- Type-check: `npm run typecheck`
- Build frontend: `npm run build`
- Build Windows app: `npm run tauri build`
- Build Android debug APK (`aarch64`): `npm run tauri android build -- --apk --debug --target aarch64`

## Pull request description
```
Task: NNN - <title>

What changed:
- ...

How it was checked:
- Tests: <command and result>
- Screenshots: tasks/screenshots/NNN/ (if any)

Notes for review:
- Anything unclear, any assumption made, anything spotted outside the task.
```
