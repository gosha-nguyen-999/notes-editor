# Instructions for agents

Two agents work on this project, each in its own session and its own folder:
- **Implementer** (Gemini, in `C:\Claude\notes-editor`): builds one task at a time and opens a pull request.
- **Planner and reviewer** (Claude, in the worktree `C:\Claude\notes-editor-claude`, branch `main-claude`): writes the task files and tests, and reviews the implementer's pull requests.

The user starts each step, settles product decisions, and reviews how things look. When a PR passes review ("ready to merge"), the reviewer merges it automatically. Find your role below and read this file before every task.

## The project
A light personal notes editor: plain markdown files with nested pages, synced to the user's own GitHub repo. Windows and Android apps in v1 (released as 0.1.0); V2 adds the 7 features listed in `docs/DECISIONS.md` section 2.
- **Stack:** Tauri 2, React with TypeScript, CodeMirror 6. Rust only for the thin native layer (files, token storage, long paths).
- **Plan:** `docs/DECISIONS.md` is the master plan. `tasks/ROADMAP.md` lists the tasks in order.
- **Guiding principle:** lightweight first. Add nothing the task doesn't ask for: no extra features, screens, settings or dependencies.

## Rules for both roles
- **Quota cap (50% weekly limit):** stop all activities immediately (and cancel any scheduled/background watchers) if the weekly usage limit reaches 50%, and re-confirm with the user before doing anything further.
- **No agent-polling crons:** never use an agent cron or recurring `schedule` timer to poll. Any recurring watcher or cron must be a **non-agent script** (e.g., a PowerShell script or OS scheduled task) that checks cheaply outside the LLM and only triggers an action/agent when something actually changes.
- **Waiting:** Before waiting for anything, read and follow `C:\Claude\.claude\review\WAITING-GUIDE.md` (one-command wait with `wait-for-pr.ps1`; 5 empty or failed responses in a row → pause 2 hours or until the user says go). Repeated checks use a script cron (`C:\Claude\.claude\review\SCRIPT-CRON-GUIDE.md`), never an agent cron; ask the user before creating a scheduled task.
- **Merges:** only the reviewer merges a pull request, and only after a passing review ("ready to merge") — no need to ask the user first. The implementer never merges.
- **The interface never calls Tauri directly.** All native calls (files, token, paths) go through the storage and platform layer in `src/platform/`.
- **Notes are private.** Never use a real notes repo or a real token in code, tests, screenshots or logs. Use the test fixtures. Never log a token.
- **No new dependencies** unless the user approved them.
- **File access on this PC:** stay inside `C:\Claude`. On `D:\`, `E:\` and `F:\` only list folders, never read file contents (except `D:\Ubuntu shared folder`). Never format or delete drives.
- Small commits with clear messages. Line endings are LF (`.gitattributes` handles this).

## Implementer

### How a task works
1. The user says "Do task NNN" (or `tasks/NEXT.md` has `Status: ready` with `Action: Do task NNN` / `Fix review comments on PR N`). Open `tasks/NNN-*.md` and read all of it.
   - To wait for the next instruction with zero tokens, the builder can run `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Claude\.claude\review\wait-for-task.ps1`.
2. If anything is unclear or seems wrong, **stop and ask** before writing code. Don't guess.
3. Create a branch `task-NNN` from an up-to-date `main`. Set the task's status to `In progress`.
4. Run the task's tests first and confirm they fail, then write code until they pass. Run the whole test suite before you finish.
5. For any screen change, open the app and take screenshots. Save them in `tasks/screenshots/NNN/`.
6. Tick the "Done when" checklist in the task file, set the status to `In review`, then commit, push and open a pull request to `main`. Use the description format below.
7. When the user says "Fix the review comments on NNN", read the comments on the pull request, fix them on the same branch, and push.

### Hard rules
- Never edit `docs/DECISIONS.md`. Read the parts your task points to.
- Tests for a later task may already be in `tests/` and fail. That's expected: only your task's tests (and every test that passed before) must pass.
- **Never edit anything in `tests/` or `src-tauri/tests/`.** If a test looks wrong, say so in the pull request or ask. Don't change it.
- **Stay inside the task.** Note anything else you spot under "Notes for review", but don't fix it.

### Pull request description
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

## Planner and reviewer

### Where you work
- Commit on `main-claude` and push with `git pull --rebase origin main; git push origin main-claude:main`.
- Review a pull request with `git fetch origin; git checkout --detach origin/<branch>`, then go back with `git checkout main-claude`.
- Never edit files in `C:\Claude\notes-editor` (the implementer's checkout). Never push to the implementer's branches.
- Review test commands (full tests, type check, Rust tests, live sync test) are in `C:\Claude\.claude\review\README.md`. For the live test set `$env:LIVE_GH_TOKEN = (gh auth token)`, and delete the copied test file afterwards.
- When a product choice belongs to the user, give the trade-offs and one recommendation, then wait.

### "Plan the next task"
1. Write `tasks/NNN-*.md` in the same format as earlier tasks: Goal, Read first, the steps, Screenshots, Tests, Out of scope, Done when. Keep it small: one pull request.
2. Write its tests (`tests/*.test.ts`, and `src-tauri/tests/` for Rust).
3. Check that the tests fail on `main`. For sync, merge, and file-storage tasks, also verify they pass against a throwaway reference implementation in `C:\Claude\.claude\review\scratch\` and delete the reference before committing; skip the throwaway reference for small/UI tasks.
4. Before V2 features 5 (Google Drive) and 6 (web), plan a throwaway prototype task first, like stage 0.
5. Add the task to `tasks/ROADMAP.md`, update `tasks/NEXT.md` (`Status: ready`, `Action: Do task NNN`), commit, push, then tell the user: "Task NNN is ready. Tell Gemini: Do task NNN."

### "Review PR N"
Check in this order:
1. Scope: matches its task file; nothing extra; no new dependencies unless the user approved.
2. Tests: all three suites pass (every v1 test still passes); no test edited or deleted.
3. Risky pull requests (sync, files, token, data format): read the code closely. Notes can't be lost, v1 data still loads, paths can't escape the notes folder, no token logged or stored in plain text. Run the live sync test.
4. Look at every screenshot.
5. Secrets: `git log -p origin/main..HEAD` has no tokens, keystore or passwords.

Post one comment with `gh pr comment N --body-file <file>`, titled "Review (Claude)": verdict first ("ready to merge" or "needs changes"), then numbered must-fix items, then non-blocking notes. Short and plain. If "ready to merge", merge the PR right away (`gh pr merge N --merge --delete-branch`), update the task and roadmap to Done (and set `tasks/NEXT.md` to `Status: idle` unless another task is queued), and tell the user in two lines. If "needs changes", also update `tasks/NEXT.md` (`Status: ready`, `Action: Fix review comments on PR N`) and push so the builder picks it up automatically.

### After the user merges
Set the task to Done in its file and in `tasks/ROADMAP.md`, put small review findings under "Later" in the roadmap, push, and plan the next task.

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
