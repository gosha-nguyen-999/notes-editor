# Task 002: Project skeleton

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Set up the real app's project at the repo root: Tauri 2 + React + TypeScript (Vite) for Windows and Android, with a test runner. No features yet, just a clean base that every later task builds on.

## Read first
- `docs/DECISIONS.md`: section 3 (Agreed), especially the storage layer, the platform-layer rule and the interface workflow.
- `AGENTS.md`.
- `spike/` shows a working Tauri + CodeMirror setup on this machine. Reuse what helps, but don't copy its throwaway code.

## Layout
```
package.json, vite.config.ts, tsconfig.json   (repo root)
src/
  core/       pure TypeScript logic, no Tauri or DOM imports (names, tree, sync later)
  platform/   the only place allowed to import @tauri-apps/* (empty placeholder for now)
  ui/         React components
  main.tsx
src-tauri/    Rust side, Android target initialised
tests/        written by Claude; don't edit
```
`spike/` stays as it is and must not be part of the root build or test run.

## Allowed dependencies
- From the official `create-tauri-app` React + TypeScript template (Vite). Remove `tauri-plugin-opener` and the template's demo greet command.
- `vitest` (dev) for tests.
- CodeMirror 6 packages: `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-markdown`. Installed now, used in later tasks.
- Nothing else.

## Steps
1. Scaffold at the repo root. App name **Notes Editor**, identifier `com.noteseditor.app`. Window title "Notes Editor".
2. TypeScript `strict: true`.
3. Create `src/core/app.ts` exporting `APP_NAME = "Notes Editor"`.
4. The main screen shows only the text "Notes Editor" in the centre. Plain is fine.
5. Configure Vitest to run `tests/**/*.test.ts` and ignore `spike/`.
6. Add the npm scripts `dev` (tauri dev), `build`, `test` (vitest run) and `typecheck` (tsc --noEmit).
7. Run `tauri android init` and confirm a debug APK builds (aarch64 only).
8. Fill in the **Environment** section of `AGENTS.md` with the exact commands to install, run, test, type-check and build the Windows app and the Android APK. That's the only change allowed in `AGENTS.md`.
9. Root `.gitignore`: `node_modules`, `dist`, `src-tauri/target`, Android build outputs, and `*.apk`.

## Tests
- `tests/smoke.test.ts` checks that `APP_NAME` is "Notes Editor". Make it pass.

## Out of scope
- Any feature: editor, page tree, storage, sync, settings, styling beyond the one centred line.

## Done when
- [x] `npm test` runs only `tests/`, not `spike/`. `smoke.test.ts` passes. `names.test.ts` is expected to fail until task 003; say so in the pull request.
- [x] `npm run typecheck` passes.
- [x] `npm run dev` opens the window on Windows (screenshot in `tasks/screenshots/002/`).
- [x] An aarch64 debug APK builds. Give its path in the pull request; don't commit it.
- [x] Only the allowed dependencies.
- [x] The `AGENTS.md` Environment section is filled in.
- [x] Pull request opened with the description from `AGENTS.md`.
