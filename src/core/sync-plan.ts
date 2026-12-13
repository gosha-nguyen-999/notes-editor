import { ASSETS_DIR, isPageAssetPath } from "./attachments";
import type { FileSystem } from "./fs";

export type ShaMap = Record<string, string>;

const SHA_RE = /^[0-9a-f]{40}$/;

function comparePlain(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function isSafeRelativePath(path: string): boolean {
  if (
    !path ||
    path.startsWith("/") ||
    path.endsWith("/") ||
    path.includes("\\") ||
    path.includes("\0")
  ) {
    return false;
  }
  const parts = path.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") {
      return false;
    }
  }
  return true;
}

/**
 * Synced files:
 * - every `.md` file outside dot folders;
 * - every page asset under `<page>/.assets/<file>`;
 * - everything under `.trash/<id>/`;
 * - `.json` files under `.notes-editor/`.
 */
export function isSyncedPath(path: string): boolean {
  if (!isSafeRelativePath(path)) return false;
  if (isPageAssetPath(path)) return true;

  const parts = path.split("/");
  const first = parts[0];
  const last = parts[parts.length - 1];

  if (first === ".trash") {
    return parts.length >= 3 && !parts[1].startsWith(".");
  }

  if (first === ".notes-editor") {
    if (parts.length < 2) return false;
    for (let i = 1; i < parts.length; i++) {
      if (parts[i].startsWith(".")) return false;
    }
    return last.endsWith(".json") && last.length > 5;
  }

  for (const part of parts) {
    if (part.startsWith(".")) return false;
  }
  return last.endsWith(".md") && last.length > 3;
}

/** True for synced binary files: page assets and non-.md/non-.json files inside `.trash/<id>/`. */
export function isBinarySyncedPath(path: string): boolean {
  if (!isSafeRelativePath(path)) return false;
  if (isPageAssetPath(path)) return true;

  const parts = path.split("/");
  if (parts[0] === ".trash" && parts.length >= 3 && !parts[1].startsWith(".")) {
    const lowerLast = parts[parts.length - 1].toLowerCase();
    return !lowerLast.endsWith(".md") && !lowerLast.endsWith(".json");
  }
  return false;
}

/** True for real markdown pages (synced, not under a dot folder, and not a page asset). */
export function isPagePath(path: string): boolean {
  return isSyncedPath(path) && !path.startsWith(".") && !isPageAssetPath(path);
}

export type SyncActionKind =
  | "upload"
  | "delete-remote"
  | "download"
  | "delete-local"
  | "merge"
  | "add-add"
  | "keep-local"
  | "keep-remote"
  | "same";

export interface SyncAction {
  path: string;
  action: SyncActionKind;
}

/** One action per synced path that changed anywhere, sorted by path (plain string order). */
export function planSync(
  base: ShaMap,
  local: ShaMap,
  remote: ShaMap,
): SyncAction[] {
  const pathSet = new Set<string>();
  for (const p of Object.keys(base)) {
    if (isSyncedPath(p)) pathSet.add(p);
  }
  for (const p of Object.keys(local)) {
    if (isSyncedPath(p)) pathSet.add(p);
  }
  for (const p of Object.keys(remote)) {
    if (isSyncedPath(p)) pathSet.add(p);
  }

  const paths = [...pathSet].sort(comparePlain);
  const actions: SyncAction[] = [];

  for (const path of paths) {
    const b = base[path];
    const l = local[path];
    const r = remote[path];

    if (b === l && l === r) {
      continue;
    }
    if (l === r) {
      actions.push({ path, action: "same" });
      continue;
    }
    if (b === r) {
      actions.push({
        path,
        action: l === undefined ? "delete-remote" : "upload",
      });
      continue;
    }
    if (b === l) {
      actions.push({
        path,
        action: r === undefined ? "delete-local" : "download",
      });
      continue;
    }
    if (b === undefined) {
      actions.push({ path, action: "add-add" });
    } else if (r === undefined) {
      actions.push({ path, action: "keep-local" });
    } else if (l === undefined) {
      actions.push({ path, action: "keep-remote" });
    } else {
      actions.push({ path, action: "merge" });
    }
  }

  return actions;
}

/**
 * "Sync: 1 edited, 1 moved, 1 added, 1 deleted": pages only, counting what this device sends.
 * A deleted page plus an added page with the deleted page's base SHA counts as one move.
 * Other files only: "Sync: other changes".
 */
export function commitMessage(
  plan: SyncAction[],
  base: ShaMap,
  local: ShaMap,
): string {
  let edited = 0;
  let moved = 0;
  let added = 0;

  const deletedShas = new Map<string, number>();
  const addedPaths: string[] = [];

  for (const item of plan) {
    if (!isPagePath(item.path)) continue;

    if (item.action === "delete-remote") {
      const sha = base[item.path];
      if (sha !== undefined) {
        deletedShas.set(sha, (deletedShas.get(sha) ?? 0) + 1);
      }
    } else if (item.action === "upload") {
      if (base[item.path] === undefined) {
        addedPaths.push(item.path);
      } else {
        edited += 1;
      }
    } else if (item.action === "merge" || item.action === "keep-local") {
      edited += 1;
    }
  }

  for (const path of addedPaths) {
    const sha = local[path];
    const remaining = sha !== undefined ? (deletedShas.get(sha) ?? 0) : 0;
    if (sha !== undefined && remaining > 0) {
      deletedShas.set(sha, remaining - 1);
      moved += 1;
    } else {
      added += 1;
    }
  }

  let deleted = 0;
  for (const count of deletedShas.values()) {
    deleted += count;
  }

  const parts: string[] = [];
  if (edited > 0) parts.push(`${edited} edited`);
  if (moved > 0) parts.push(`${moved} moved`);
  if (added > 0) parts.push(`${added} added`);
  if (deleted > 0) parts.push(`${deleted} deleted`);

  return parts.length > 0 ? `Sync: ${parts.join(", ")}` : "Sync: other changes";
}

const textEncoder = new TextEncoder();

/** SHA-1 of `"blob <byteLength>\0" + bytes` (matches git blob SHA). */
export async function gitBlobShaBytes(bytes: Uint8Array): Promise<string> {
  const header = textEncoder.encode(`blob ${bytes.byteLength}\0`);
  const combined = new Uint8Array(header.byteLength + bytes.byteLength);
  combined.set(header, 0);
  combined.set(bytes, header.byteLength);

  const digest = await crypto.subtle.digest("SHA-1", combined);
  const hash = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < hash.length; i++) {
    hex += hash[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/** SHA-1 of `"blob <utf8 length>\0" + utf8 bytes` (matches git blob SHA). */
export async function gitBlobSha(text: string): Promise<string> {
  return gitBlobShaBytes(textEncoder.encode(text));
}

/** Finds groups of paths that differ only in letter case (which can't coexist on Windows). */
export function caseClashes(paths: string[]): string[][] {
  const buckets = new Map<string, string[]>();
  for (const p of paths) {
    const key = p.normalize("NFC").toLowerCase();
    const list = buckets.get(key);
    if (list) {
      list.push(p);
    } else {
      buckets.set(key, [p]);
    }
  }

  const clashes: string[][] = [];
  for (const group of buckets.values()) {
    if (group.length >= 2) {
      group.sort(comparePlain);
      clashes.push(group);
    }
  }
  clashes.sort((a, b) => comparePlain(a[0], b[0]));
  return clashes;
}

export interface SyncState {
  version: 1;
  branch: string;
  commit: string | null;
  files: ShaMap;
}

export function emptySyncState(branch: string): SyncState {
  return { version: 1, branch, commit: null, files: {} };
}

/** null file → empty; another branch → empty; damaged → null. */
export function parseSyncState(
  text: string | null,
  branch: string,
): SyncState | null {
  if (text === null) {
    return emptySyncState(branch);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1) return null;
  if (typeof obj.branch !== "string" || obj.branch.length === 0) return null;

  if (
    obj.commit !== null &&
    (typeof obj.commit !== "string" || !SHA_RE.test(obj.commit))
  ) {
    return null;
  }

  if (
    typeof obj.files !== "object" ||
    obj.files === null ||
    Array.isArray(obj.files)
  ) {
    return null;
  }

  const files: ShaMap = {};
  for (const [path, sha] of Object.entries(
    obj.files as Record<string, unknown>,
  )) {
    if (!isSyncedPath(path) || typeof sha !== "string" || !SHA_RE.test(sha)) {
      return null;
    }
    files[path] = sha;
  }

  if (obj.branch !== branch) {
    return emptySyncState(branch);
  }

  return {
    version: 1,
    branch: obj.branch,
    commit: obj.commit,
    files,
  };
}

export function serializeSyncState(s: SyncState): string {
  const sortedFiles: ShaMap = {};
  for (const key of Object.keys(s.files).sort(comparePlain)) {
    sortedFiles[key] = s.files[key];
  }
  return (
    JSON.stringify(
      {
        version: 1,
        branch: s.branch,
        commit: s.commit,
        files: sortedFiles,
      },
      null,
      2,
    ) + "\n"
  );
}

/** Recursively hashes every synced file in `fs`, skipping `.git` and other unsynced dot folders. */
export async function scanLocal(fs: FileSystem): Promise<ShaMap> {
  const out: ShaMap = {};

  async function walk(dir: string): Promise<void> {
    const entries = await fs.list(dir);
    for (const entry of entries) {
      const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
      if (entry.kind === "dir") {
        if (dir === "") {
          // At root, only descend into non-dot folders, .trash, and .notes-editor (skip .git, .github, etc.)
          if (
            entry.name.startsWith(".") &&
            entry.name !== ".trash" &&
            entry.name !== ".notes-editor"
          ) {
            continue;
          }
          await walk(rel);
        } else if (dir === ".trash") {
          if (entry.name.startsWith(".")) continue;
          await walk(rel);
        } else if (dir.startsWith(".trash/")) {
          // Everything under .trash/<id>/ is synced
          await walk(rel);
        } else if (dir === ".notes-editor" || dir.startsWith(".notes-editor/")) {
          if (entry.name.startsWith(".")) continue;
          await walk(rel);
        } else if (dir.endsWith(`/${ASSETS_DIR}`)) {
          // Page asset folders are 1 level deep only; skip nested subdirectories
          continue;
        } else {
          // Regular page folders descend into `.assets` and non-dot subfolders
          if (entry.name === ASSETS_DIR) {
            await walk(rel);
          } else if (entry.name.startsWith(".")) {
            continue;
          } else {
            await walk(rel);
          }
        }
      } else if (isSyncedPath(rel)) {
        if (isBinarySyncedPath(rel)) {
          const bytes = fs.readBytes
            ? await fs.readBytes(rel)
            : textEncoder.encode(await fs.readText(rel));
          out[rel] = await gitBlobShaBytes(bytes);
        } else {
          const text = await fs.readText(rel);
          out[rel] = await gitBlobSha(text);
        }
      }
    }
  }

  await walk("");
  return out;
}
