# Task 004: Page store (pages on top of files)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The storage layer's page logic: turn a folder of `.md` files into a page tree, and create, read, write, rename, move and delete pages, following the `X.md` + `X/` rule. It runs on a small file-system interface, so this task also adds an in-memory file system for the tests. The real files on Windows and Android come in task 005. Task 003 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" and "Page names"; section 3, "Storage layer".
- `src/core/names.ts`: use `cleanPageName`, `findClash` and `compareNatural`. Don't copy their logic.

## Where
All pure TypeScript in `src/core/`. No Tauri, DOM or Node imports.
- `src/core/fs.ts`: the `FileSystem` interface.
- `src/core/memory-fs.ts`: `MemoryFileSystem`.
- `src/core/pages.ts`: `PageStore`, `PageError`, `TreeNode`.

## API (the tests rely on these exact names)
```ts
// src/core/fs.ts
export type EntryKind = "file" | "dir";
export interface DirEntry { name: string; kind: EntryKind }

/** Paths are relative to the notes folder, use "/" and have no leading or trailing slash. "" is the notes folder itself. */
export interface FileSystem {
  /** Direct children of a folder, any order. A missing folder gives []. */
  list(dir: string): Promise<DirEntry[]>;
  /** "file", "dir" or null if nothing is there. "" is always "dir". */
  exists(path: string): Promise<EntryKind | null>;
  /** Throws if the file is missing. */
  readText(path: string): Promise<string>;
  /** Creates or overwrites the file, creating parent folders as needed. */
  writeText(path: string, text: string): Promise<void>;
  /** Moves a file or a whole folder. Creates the target's parent folders. Throws if `to` already exists. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file or an empty folder. Throws if the folder is not empty or nothing is there. */
  remove(path: string): Promise<void>;
}

// src/core/memory-fs.ts
export class MemoryFileSystem implements FileSystem {
  /** Keys are file paths with their text. A key ending in "/" is an empty folder. */
  constructor(files?: Record<string, string>);
  /** Every file with its text, plus every empty folder as "path/": "". Same format as the constructor. */
  snapshot(): Record<string, string>;
  // ...plus the FileSystem methods. Case-sensitive, like Android.
}

// src/core/pages.ts
/** A page path is the page titles from the top joined with "/", e.g. "Work/Week 2". The top level's path is "". */
export interface TreeNode {
  name: string;        // the title
  path: string;
  hasFile: boolean;    // false for a folder with no matching .md file
  children: TreeNode[];
}

export type PageErrorCode = "not-found" | "invalid-name" | "clash" | "into-itself";

export class PageError extends Error {
  code: PageErrorCode;
  nameError?: NameError;   // with "invalid-name", from cleanPageName
  char?: string;           // with "invalid-name" + "forbidden-char"
  clashWith?: string;      // with "clash": the existing sibling's name as it is stored
}

export class PageStore {
  constructor(fs: FileSystem);
  listTree(): Promise<TreeNode[]>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  /** Returns the new page's path. `parent` is "" for the top level. */
  createPage(parent: string, title: string): Promise<string>;
  /** Returns the page's new path. */
  rename(path: string, newTitle: string): Promise<string>;
  /** Returns the page's new path. `newParent` is "" for the top level. */
  move(path: string, newParent: string): Promise<string>;
  deletePage(path: string): Promise<void>;
  /** Creates the missing X.md for folder-only pages. Returns the paths of the pages it created. */
  fixMissingPages(): Promise<string[]>;
}
```

## Rules
**Tree (`listTree`)**
- A file `X.md` is the page `X`. A folder `X/` holds the children of page `X`.
- A folder with no matching `X.md` is still a page (`hasFile: false`), but only if it contains at least one page somewhere below. So an `images/` folder with only pictures doesn't show.
- Skip every file or folder whose name starts with `.` (e.g. `.notes-editor/`, `.trash/`, `.git/`). Skip files that don't end in `.md`.
- Children sorted with `compareNatural` at every level.

**A page "exists"** if it has an `.md` file or a folder. Any operation on a page that doesn't exist, or under a parent that doesn't exist, throws `PageError` with `not-found`.

**read / write**
- `read` gives the file's text. A folder-only page reads as `""`.
- `write` overwrites `X.md`. On a folder-only page it creates `X.md`.

**createPage**
- Clean the title with `cleanPageName`. If it's invalid, throw `invalid-name` with `nameError` (and `char`). Use the cleaned (possibly trimmed) name.
- If `findClash` finds a sibling (page or folder-only page), throw `clash` with `clashWith`.
- Write an empty `X.md`. The parent's folder is created if it didn't exist.

**rename**
- Same name cleaning and clash check, with `self` set to the current name, so changing only capitals is allowed. The same name exactly: do nothing and return the path.
- Rename `X.md` and `X/` (whichever exist) together.

**move**
- Moving a page into itself or into one of its children throws `into-itself`. Careful: `Work` into `Workshop` is allowed; compare whole path parts, not text prefixes.
- Moving to the parent it's already under: do nothing and return the path.
- If the name clashes at the target (`findClash`, no `self`), throw `clash`.
- Move `X.md` and `X/` together.

**deletePage**
- Remove `X.md` and every `.md` file under `X/`. Then remove folders under `X/` that are now empty, and `X/` itself if empty. Any other file (pictures etc.) is left where it is, with its folders.
- Trash comes in a later task: here, deleting is permanent.

**fixMissingPages**
- For every folder that `listTree` would show as folder-only (no `X.md`, but at least one page somewhere inside), write an empty `X.md`. Nested ones too: `A/B/C/D.md` alone creates `A.md`, `A/B.md` and `A/B/C.md`.
- Folders with no pages inside, and dot folders, are left alone.
- Returns the created page paths, parents before children. The app will call this on start and after each sync (later tasks); `listTree` itself never writes.

**Tidying the old parent (after move and deletePage)**
- If the old parent page has an `.md` file and its folder is now empty, remove the folder ("a folder appears with the first child and is removed with the last").
- If the old parent is folder-only, leave its folder alone, even if empty (the app never deletes a folder with no matching `.md`).

## Steps
1. Write `fs.ts`, then `memory-fs.ts`, and make `tests/memory-fs.test.ts` pass.
2. Write `pages.ts` and make `tests/pages.test.ts` pass.
3. Add `"tests"` to `include` in `tsconfig.json`, so `npm run typecheck` also checks the tests. Fix any type error in `src/`; if a test file has one, say so in the pull request (don't edit it).

## Tests
- `tests/memory-fs.test.ts` and `tests/pages.test.ts`. Make them pass. Don't edit them.

## Out of scope
- Real files, Tauri, the platform layer (task 005). Any interface.
- Trash, sync, settings, the notes-folder setting, long-path warnings.
- Picking up changes made by other programs.

## Done when
- [x] `npm test` passes (the whole suite).
- [x] `npm run typecheck` passes, with `tests` included.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
