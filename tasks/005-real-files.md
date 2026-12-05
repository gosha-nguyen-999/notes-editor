# Task 005: Real files on Windows and Android

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Implement the `FileSystem` interface from task 004 on real files, for both Windows and Android. The file work is done in Rust (the thin native layer), tested with `cargo test` on real folders, including Windows paths longer than 260 characters. The TypeScript side becomes a thin wrapper in `src/platform/`. Task 004 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" (Windows, Android, long paths); section 3, "Storage layer", "Platform-layer rule", "Language".
- `src/core/fs.ts`: the contract. The Rust side must behave exactly like it, and like `MemoryFileSystem`, except that Windows ignores capitals in names.
- `AGENTS.md`.

## Rust: `src-tauri/src/notes_fs.rs`
Add `pub mod notes_fs;` to `lib.rs`. The tests in `src-tauri/tests/notes_fs.rs` rely on these exact names:
```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind { File, Dir }

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DirEntry { pub name: String, pub kind: EntryKind }

pub struct NotesFs { /* root folder */ }

impl NotesFs {
    /// Everything happens inside `root`. The root folder is created when first needed.
    pub fn new(root: std::path::PathBuf) -> NotesFs;
    pub fn list(&self, path: &str) -> Result<Vec<DirEntry>, String>;
    pub fn exists(&self, path: &str) -> Result<Option<EntryKind>, String>;
    pub fn read_text(&self, path: &str) -> Result<String, String>;
    pub fn write_text(&self, path: &str, text: &str) -> Result<(), String>;
    pub fn rename(&self, from: &str, to: &str) -> Result<(), String>;
    pub fn remove(&self, path: &str) -> Result<(), String>;
}
```

### Rules
- **Same behaviour as `src/core/fs.ts`.** A missing folder lists as `[]`. `exists("")` is `Dir`. `rename` creates the target's parent folders and fails if the target exists. `remove` removes a file or an empty folder only.
- **Paths stay inside the root.** A path is relative and uses `/`. Return an error, before touching the disk, for: a leading or trailing `/`, `\`, `:`, an empty segment (`a//b`), and `.` or `..` segments. `""` is only allowed for `list` and `exists`.
- **Safe writes.** `write_text` writes to a temporary file in the same folder, named with a leading dot (e.g. `.Work.md.tmp`), then renames it over the target. A crash mid-write never leaves a half-written note, and no temporary file stays behind after a normal write. Text is UTF-8.
- **Capitals-only rename.** On Windows, `exists("WORK.md")` is true when `Work.md` exists. `rename` must still allow a target that differs from the source only in capitals (compare the two paths in lowercase). Every other existing target is an error.
- **Long paths.** Windows paths over 260 characters must work for every method. Rust's standard file functions handle this for absolute paths. Don't use anything that breaks it, and the long-path test must pass.
- **Error messages** must never contain note text. A path in a message is fine.

## Tauri commands (`lib.rs`)
- Commands `fs_list`, `fs_exists`, `fs_read_text`, `fs_write_text`, `fs_rename`, `fs_remove`, with the same arguments as the methods (`path`, `text`, `from`, `to`). Each returns the method's result; errors are strings.
- One `NotesFs` kept in Tauri's managed state. Its root is `<app data folder>/notes` on both Windows and Android (`app.path().app_data_dir()`). Choosing a Windows folder comes with the setup screen in a later task.
- No Tauri plugins and no new crates.

## TypeScript: `src/platform/`
- `src/platform/tauri-fs.ts`: `export class TauriFileSystem implements FileSystem`, calling the commands with `invoke` from `@tauri-apps/api/core`. Nothing else in it.
- `src/platform/index.ts`: `export function notesFileSystem(): FileSystem`, returning one shared `TauriFileSystem`.

## Screen
Keep the main screen. Under "Notes Editor", add one line: the number of pages in the notes folder, e.g. `2 pages` (`new PageStore(notesFileSystem()).listTree()`, counting pages at every level). On an error, show `Couldn't open the notes folder.` and log the error to the console. Plain text, no styling. It's a temporary check that the wiring works; the page tree replaces it later.

## Steps
1. Write `notes_fs.rs` and make `cargo test --manifest-path src-tauri/Cargo.toml` pass on Windows.
2. Add the commands and the managed state.
3. Write the two TypeScript files and the screen line.
4. Add the npm script `test:rust` (`cargo test --manifest-path src-tauri/Cargo.toml`) and add it to the **Environment** section of `AGENTS.md` (the only change allowed there).
5. Windows check: run the app once, close it, put `Test.md` and `Test/Child.md` in `%APPDATA%\com.noteseditor.app\notes`, run it again. Screenshot showing `2 pages`. Then delete the two test files.
6. Android check: build the debug APK, install it, screenshot showing `0 pages` (no error).

## Tests
- `src-tauri/tests/notes_fs.rs` (Rust). Make it pass on Windows. Don't edit it.
- The existing `tests/` must still pass.

## Out of scope
- Choosing the notes folder, the setup screen, the long-path warning in the interface.
- Picking up changes made by other programs, sync, token storage.
- Any interface beyond the one line.

## Done when
- [x] `npm run test:rust` passes on Windows (including the long-path test).
- [x] `npm test` and `npm run typecheck` pass.
- [ ] Screenshots in `tasks/screenshots/005/`: Windows `2 pages` (done), Android `0 pages` (Pending: user will install on the phone).
- [x] An aarch64 debug APK builds. Give its path in the pull request; don't commit it.
- [x] No new dependencies (npm or crates).
- [x] Pull request opened with the description from `AGENTS.md`.
