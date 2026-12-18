import { MAX_ATTACHMENT_BYTES, uniqueAssetName } from "./attachments";
import type { FileSystem } from "./fs";
import {
  caseClashes,
  commitMessage,
  gitBlobSha,
  gitBlobShaBytes,
  isBinarySyncedPath,
  isPagePath,
  isSyncedPath,
  planSync,
  scanLocal,
  type ShaMap,
  type SyncAction,
  type SyncState,
} from "./sync-plan";

export interface RemoteHead {
  commit: string;
  tree: string;
}

export interface TreeChange {
  path: string;
  /** `null` deletes the file from the tree. */
  sha: string | null;
}

export type RemoteErrorKind =
  | "offline"
  | "auth"
  | "rate-limited"
  | "not-found"
  | "other";

export class RemoteError extends Error {
  readonly kind: RemoteErrorKind;

  constructor(kind: RemoteErrorKind, message: string) {
    super(message);
    this.name = "RemoteError";
    this.kind = kind;
  }
}

export interface Remote {
  /** `null` when the repository is empty. */
  getHead(): Promise<RemoteHead | null>;
  /** All blob paths in the tree. */
  getFiles(tree: string): Promise<ShaMap>;
  getBlob(sha: string): Promise<string>;
  /** Optional batch text-blob reader (e.g. GitHub GraphQL) to avoid N+1 HTTP calls. */
  getBlobs?(shas: readonly string[]): Promise<Record<string, string>>;
  getBlobBytes?(sha: string): Promise<Uint8Array>;
  createBlob(text: string): Promise<string>;
  createBlobBytes?(bytes: Uint8Array): Promise<string>;
  createTree(baseTree: string, changes: TreeChange[]): Promise<string>;
  createCommit(message: string, tree: string, parent: string): Promise<string>;
  /** `false` when the branch moved (not a fast-forward). */
  updateRef(commit: string, expected: string): Promise<boolean>;
  /** Empty repo only. */
  createFirstFile(path: string, text: string, message: string): Promise<void>;
  createFirstFileBytes?(
    path: string,
    bytes: Uint8Array,
    message: string,
  ): Promise<void>;
}

export interface SyncStoreLike {
  load(branch: string): Promise<SyncState | null>;
  readBase(path: string): Promise<string | null>;
  commit(
    state: SyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void>;
}

export type MergeFn = (
  base: string,
  local: string,
  remote: string,
) => string | null;

export interface SyncConflict {
  path: string;
  kind: "merge" | "add-add";
  remoteSha: string;
  remoteText: string;
}

export type SyncResult =
  | {
      ok: true;
      commit: string | null;
      message: string | null;
      uploaded: string[];
      downloaded: string[];
      deletedLocal: string[];
      merged: string[];
      conflicts: SyncConflict[];
      skipped: string[];
      caseClashes: string[][];
    }
  | {
      ok: false;
      error:
        | "damaged-state"
        | "mass-delete"
        | "offline"
        | "auth"
        | "rate-limited"
        | "not-found"
        | "busy"
        | "other";
      message: string;
      deletingPages?: string[];
      uploadingCount?: number;
    };

export interface FolderDeleteSummary {
  /** Top-level folder name, or "(Top level)" for root pages without a "/". */
  folder: string;
  count: number;
}

export function summarizeDeletingPages(
  deletingPages: readonly string[],
): FolderDeleteSummary[] {
  if (deletingPages.length === 0) return [];
  const counts = new Map<string, number>();
  for (const path of deletingPages) {
    const slash = path.indexOf("/");
    const folder = slash === -1 ? "(Top level)" : path.slice(0, slash);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([folder, count]) => ({ folder, count }))
    .sort((a, b) => b.count - a.count || comparePlain(a.folder, b.folder));
}

export const MAX_ATTEMPTS = 3;
export const MASS_DELETE_MIN = 10;

function comparePlain(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function omitPaths(map: ShaMap, exclude: ReadonlySet<string>): ShaMap {
  if (exclude.size === 0) return { ...map };
  const out: ShaMap = {};
  for (const [k, v] of Object.entries(map)) {
    if (!exclude.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

const syncTextEncoder = new TextEncoder();
const syncTextDecoder = new TextDecoder("utf-8");

async function readLocalBytes(
  fs: FileSystem,
  path: string,
): Promise<Uint8Array> {
  if (fs.readBytes) {
    return fs.readBytes(path);
  }
  return syncTextEncoder.encode(await fs.readText(path));
}

async function writeLocalBytes(
  fs: FileSystem,
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  if (fs.writeBytes) {
    await fs.writeBytes(path, bytes);
  } else {
    await fs.writeText(path, syncTextDecoder.decode(bytes));
  }
}

async function hashLocalFile(
  fs: FileSystem,
  path: string,
): Promise<string | undefined> {
  if ((await fs.exists(path)) !== "file") return undefined;
  if (isBinarySyncedPath(path)) {
    return gitBlobShaBytes(await readLocalBytes(fs, path));
  }
  return gitBlobSha(await fs.readText(path));
}

async function remoteCreateBlobBytes(
  remote: Remote,
  bytes: Uint8Array,
): Promise<string> {
  if (remote.createBlobBytes) {
    return remote.createBlobBytes(bytes);
  }
  return remote.createBlob(syncTextDecoder.decode(bytes));
}

async function remoteGetBlobBytes(
  remote: Remote,
  sha: string,
): Promise<Uint8Array> {
  if (remote.getBlobBytes) {
    return remote.getBlobBytes(sha);
  }
  return syncTextEncoder.encode(await remote.getBlob(sha));
}

function conflictCopyDesiredName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot > 0 && dot < fileName.length - 1) {
    return `${fileName.slice(0, dot)} (conflict)${fileName.slice(dot)}`;
  }
  return `${fileName} (conflict)`;
}

function directChildrenInDir(paths: Iterable<string>, dir: string): string[] {
  const prefix = dir === "" ? "" : `${dir}/`;
  const names: string[] = [];
  for (const p of paths) {
    if (!p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    if (rest.length > 0 && !rest.includes("/")) {
      names.push(rest);
    }
  }
  return names;
}

async function pruneEmptyParents(
  fs: FileSystem,
  deletedPaths: Iterable<string>,
): Promise<void> {
  for (const filePath of deletedPaths) {
    let idx = filePath.lastIndexOf("/");
    while (idx > 0) {
      const dir = filePath.slice(0, idx);
      if ((await fs.exists(dir)) === "dir") {
        const entries = await fs.list(dir);
        if (entries.length > 0) {
          break;
        }
        try {
          await fs.remove(dir);
        } catch {
          break;
        }
      }
      idx = dir.lastIndexOf("/");
    }
  }
}

export async function runSync(o: {
  fs: FileSystem;
  store: SyncStoreLike;
  remote: Remote;
  branch: string;
  merge: MergeFn;
  allowMassDelete?: boolean;
  /** Included in the commit only when this sync already has other changes to send. */
  extraFileOnPush?: { path: string; text: string };
}): Promise<SyncResult> {
  const {
    fs,
    store,
    remote,
    branch,
    merge,
    allowMassDelete = false,
    extraFileOnPush,
  } = o;

  try {
    let bootstrapFile: { path: string; message: string } | null = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      // 1. Load sync state; null = damaged state -> stop without touching anything
      const state = await store.load(branch);
      if (state === null) {
        return {
          ok: false,
          error: "damaged-state",
          message:
            "Sync data is damaged; reset sync data before syncing again.",
        };
      }

      // 2. Scan local synced files and fetch remote head
      const local = await scanLocal(fs);
      const head = await remote.getHead();

      if (head === null) {
        const localPaths = Object.keys(local).sort(comparePlain);
        if (localPaths.length === 0) {
          return {
            ok: true,
            commit: null,
            message: null,
            uploaded: [],
            downloaded: [],
            deletedLocal: [],
            merged: [],
            conflicts: [],
            skipped: [],
            caseClashes: [],
          };
        }

        const firstTextPath = localPaths.find((p) => !isBinarySyncedPath(p));
        if (firstTextPath !== undefined) {
          const firstText = await fs.readText(firstTextPath);
          const firstMsg = isPagePath(firstTextPath)
            ? "Sync: 1 added"
            : "Sync: other changes";
          await remote.createFirstFile(firstTextPath, firstText, firstMsg);
          if (bootstrapFile === null) {
            bootstrapFile = { path: firstTextPath, message: firstMsg };
            attempt -= 1;
          }
          continue;
        }

        const bootstrapSkipped: string[] = [];
        let firstBinary: { path: string; bytes: Uint8Array } | null = null;
        for (const p of localPaths) {
          const bytes = await readLocalBytes(fs, p);
          if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
            bootstrapSkipped.push(p);
            continue;
          }
          firstBinary = { path: p, bytes };
          break;
        }

        if (firstBinary === null) {
          return {
            ok: true,
            commit: null,
            message: null,
            uploaded: [],
            downloaded: [],
            deletedLocal: [],
            merged: [],
            conflicts: [],
            skipped: bootstrapSkipped,
            caseClashes: [],
          };
        }

        const firstMsg = "Sync: other changes";
        if (remote.createFirstFileBytes) {
          await remote.createFirstFileBytes(
            firstBinary.path,
            firstBinary.bytes,
            firstMsg,
          );
        } else {
          await remote.createFirstFile(
            firstBinary.path,
            syncTextDecoder.decode(firstBinary.bytes),
            firstMsg,
          );
        }
        if (bootstrapFile === null) {
          bootstrapFile = { path: firstBinary.path, message: firstMsg };
          attempt -= 1;
        }
        continue;
      }

      // 3. Remote files (shortcut when head matches state.commit)
      let remoteFiles: ShaMap;
      if (state.commit === head.commit) {
        remoteFiles = { ...state.files };
      } else {
        const rawRemote = await remote.getFiles(head.tree);
        remoteFiles = {};
        for (const [path, sha] of Object.entries(rawRemote)) {
          if (isSyncedPath(path)) {
            remoteFiles[path] = sha;
          }
        }
      }

      // 4. Filter out remote case-clashes from all three views
      const clashes = caseClashes(Object.keys(remoteFiles));
      const clashSet = new Set<string>(clashes.flat());
      const baseView = omitPaths(state.files, clashSet);
      const localView = omitPaths(local, clashSet);
      const remoteView = omitPaths(remoteFiles, clashSet);

      // 5. Plan sync + mass-delete guard
      const plan = planSync(baseView, localView, remoteView);

      const remotePageCount = Object.keys(remoteView).filter(isPagePath).length;
      const deletingPages = plan
        .filter(
          (item) => item.action === "delete-remote" && isPagePath(item.path),
        )
        .map((item) => item.path.slice(0, -3))
        .sort(comparePlain);
      const deletingPagesCount = deletingPages.length;

      if (
        !allowMassDelete &&
        deletingPagesCount >= MASS_DELETE_MIN &&
        deletingPagesCount * 2 > remotePageCount
      ) {
        const uploadingCount = plan.filter(
          (item) => item.action === "upload" && isPagePath(item.path),
        ).length;
        return {
          ok: false,
          error: "mass-delete",
          message: `This sync would delete ${deletingPagesCount} of ${remotePageCount} pages on GitHub. Delete them?`,
          deletingPages,
          uploadingCount,
        };
      }

      // Prepare all remote blobs/downloads/merges in memory before touching local files
      const treeChanges: TreeChange[] = [];
      const uploaded: string[] = [];
      const conflicts: SyncConflict[] = [];
      const skipped: string[] = [];
      const effectivePlan: SyncAction[] = [];

      const toWriteLocal = new Map<
        string,
        | {
            isBinary: false;
            text: string;
            kind: "download" | "merge";
            expectedLocalSha: string | undefined;
          }
        | {
            isBinary: true;
            bytes: Uint8Array;
            kind: "download" | "merge";
            expectedLocalSha: string | undefined;
          }
      >();
      const toDeleteLocal = new Map<
        string,
        { expectedLocalSha: string | undefined }
      >();

      const nextFiles: ShaMap = { ...state.files };
      const changedBases: Record<string, string | null> = {};

      const resolveBinaryConflict = async (
        path: string,
        item: SyncAction,
      ): Promise<void> => {
        const localBytes = await readLocalBytes(fs, path);
        if (localBytes.byteLength > MAX_ATTACHMENT_BYTES) {
          skipped.push(path);
          return;
        }

        const remoteSha = remoteView[path];
        const remoteBytes = await remoteGetBlobBytes(remote, remoteSha);
        const localBlobSha = await remoteCreateBlobBytes(remote, localBytes);
        treeChanges.push({ path, sha: localBlobSha });
        uploaded.push(path);
        nextFiles[path] = localBlobSha;

        const slash = path.lastIndexOf("/");
        const dir = slash === -1 ? "" : path.slice(0, slash);
        const fileName = slash === -1 ? path : path.slice(slash + 1);
        const localEntries = await fs.list(dir);
        const existingNames = [
          ...localEntries.map((e) => e.name),
          ...directChildrenInDir(Object.keys(remoteView), dir),
          ...directChildrenInDir(toWriteLocal.keys(), dir),
          ...directChildrenInDir(
            treeChanges.map((c) => c.path),
            dir,
          ),
        ];
        const conflictName = uniqueAssetName(
          conflictCopyDesiredName(fileName),
          existingNames,
        );
        const conflictPath = dir === "" ? conflictName : `${dir}/${conflictName}`;

        treeChanges.push({ path: conflictPath, sha: remoteSha });
        toWriteLocal.set(conflictPath, {
          isBinary: true,
          bytes: remoteBytes,
          kind: "download",
          expectedLocalSha: undefined,
        });
        nextFiles[conflictPath] = remoteSha;
        effectivePlan.push(item);
      };

      for (const item of plan) {
        const { path, action } = item;
        const isBinary = isBinarySyncedPath(path);

        switch (action) {
          case "upload":
          case "keep-local": {
            if (isBinary) {
              const bytes = await readLocalBytes(fs, path);
              if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
                skipped.push(path);
                break;
              }
              const blobSha = await remoteCreateBlobBytes(remote, bytes);
              treeChanges.push({ path, sha: blobSha });
              uploaded.push(path);
              effectivePlan.push(item);
              nextFiles[path] = blobSha;
              break;
            }
            const text = await fs.readText(path);
            const blobSha = await remote.createBlob(text);
            treeChanges.push({ path, sha: blobSha });
            uploaded.push(path);
            effectivePlan.push(item);
            nextFiles[path] = blobSha;
            changedBases[path] = text;
            break;
          }

          case "delete-remote": {
            treeChanges.push({ path, sha: null });
            effectivePlan.push(item);
            delete nextFiles[path];
            if (!isBinary) {
              changedBases[path] = null;
            }
            break;
          }

          case "download":
          case "keep-remote": {
            const remoteSha = remoteView[path];
            if (isBinary) {
              const remoteBytes = await remoteGetBlobBytes(remote, remoteSha);
              toWriteLocal.set(path, {
                isBinary: true,
                bytes: remoteBytes,
                kind: "download",
                expectedLocalSha: localView[path],
              });
              effectivePlan.push(item);
              nextFiles[path] = remoteSha;
              break;
            }
            const remoteText = await remote.getBlob(remoteSha);
            toWriteLocal.set(path, {
              isBinary: false,
              text: remoteText,
              kind: "download",
              expectedLocalSha: localView[path],
            });
            effectivePlan.push(item);
            nextFiles[path] = remoteSha;
            changedBases[path] = remoteText;
            break;
          }

          case "delete-local": {
            toDeleteLocal.set(path, { expectedLocalSha: localView[path] });
            effectivePlan.push(item);
            delete nextFiles[path];
            if (!isBinary) {
              changedBases[path] = null;
            }
            break;
          }

          case "same": {
            const sha = localView[path];
            if (sha === undefined) {
              delete nextFiles[path];
              if (!isBinary) {
                changedBases[path] = null;
              }
            } else {
              nextFiles[path] = sha;
              if (!isBinary) {
                const text = await fs.readText(path);
                changedBases[path] = text;
              }
            }
            effectivePlan.push(item);
            break;
          }

          case "add-add": {
            if (isBinary) {
              await resolveBinaryConflict(path, item);
              break;
            }
            const remoteSha = remoteView[path];
            const remoteText = await remote.getBlob(remoteSha);
            conflicts.push({
              path,
              kind: "add-add",
              remoteSha,
              remoteText,
            });
            // Leave nextFiles[path] untouched (absent in base)
            break;
          }

          case "merge": {
            if (isBinary) {
              await resolveBinaryConflict(path, item);
              break;
            }
            const baseSha = baseView[path];
            const remoteSha = remoteView[path];
            const [baseText, localText, remoteText] = await Promise.all([
              store.readBase(path),
              fs.readText(path),
              remote.getBlob(remoteSha),
            ]);

            // Verify base copy exists and matches state.files[path] SHA before merging
            const baseValid =
              baseText !== null && (await gitBlobSha(baseText)) === baseSha;
            const mergedText = baseValid
              ? merge(baseText, localText, remoteText)
              : null;

            if (mergedText === null) {
              conflicts.push({
                path,
                kind: "merge",
                remoteSha,
                remoteText,
              });
              // Keep old base SHA untouched
              break;
            }

            const mergedSha = await gitBlobSha(mergedText);
            if (mergedSha !== remoteSha) {
              const blobSha = await remote.createBlob(mergedText);
              treeChanges.push({ path, sha: blobSha });
            }
            toWriteLocal.set(path, {
              isBinary: false,
              text: mergedText,
              kind: "merge",
              expectedLocalSha: localView[path],
            });
            effectivePlan.push(item);
            nextFiles[path] = mergedSha;
            changedBases[path] = mergedText;
            break;
          }
        }
      }

      // 6. Push one commit to GitHub if there are tree changes; retry safely on non-fast-forward
      let finalCommit = head.commit;
      let finalMessage: string | null = null;
      let pushedExtraFile: { path: string; text: string } | null = null;

      if (treeChanges.length > 0) {
        if (
          extraFileOnPush &&
          isSyncedPath(extraFileOnPush.path) &&
          !treeChanges.some((c) => c.path === extraFileOnPush.path)
        ) {
          const extraSha = await remote.createBlob(extraFileOnPush.text);
          treeChanges.push({ path: extraFileOnPush.path, sha: extraSha });
          nextFiles[extraFileOnPush.path] = extraSha;
          changedBases[extraFileOnPush.path] = extraFileOnPush.text;
          toDeleteLocal.delete(extraFileOnPush.path);
          toWriteLocal.delete(extraFileOnPush.path);
          pushedExtraFile = extraFileOnPush;
        }
        const msg = commitMessage(effectivePlan, baseView, localView);
        const newTree = await remote.createTree(head.tree, treeChanges);
        const newCommit = await remote.createCommit(msg, newTree, head.commit);
        const updated = await remote.updateRef(newCommit, head.commit);
        if (!updated) {
          continue;
        }
        finalCommit = newCommit;
        finalMessage = msg;
        if (pushedExtraFile !== null) {
          await fs.writeText(pushedExtraFile.path, pushedExtraFile.text);
        }
      }

      // 7. Apply local writes and deletes, re-hashing first so concurrent user edits are never overwritten
      const downloaded: string[] = [];
      const merged: string[] = [];
      const deletedLocal: string[] = [];

      const restoreOldBase = (path: string) => {
        if (state.files[path] !== undefined) {
          nextFiles[path] = state.files[path];
        } else {
          delete nextFiles[path];
        }
        delete changedBases[path];
      };

      for (const [path, write] of toWriteLocal.entries()) {
        const curSha = await hashLocalFile(fs, path);
        if (curSha !== write.expectedLocalSha) {
          skipped.push(path);
          restoreOldBase(path);
          continue;
        }
        if (write.isBinary) {
          await writeLocalBytes(fs, path, write.bytes);
        } else {
          await fs.writeText(path, write.text);
        }
        if (write.kind === "merge") {
          merged.push(path);
        } else {
          downloaded.push(path);
        }
      }

      for (const [path, del] of toDeleteLocal.entries()) {
        const curKind = await fs.exists(path);
        const curSha =
          curKind === "file" ? await hashLocalFile(fs, path) : undefined;
        if (curSha !== del.expectedLocalSha) {
          if (curSha !== undefined) {
            skipped.push(path);
            restoreOldBase(path);
            continue;
          }
          // File was already deleted locally
          deletedLocal.push(path);
          continue;
        }
        if (curKind === "file") {
          await fs.remove(path);
        }
        deletedLocal.push(path);
      }

      await pruneEmptyParents(fs, deletedLocal);

      // 8. Commit updated sync state and bases
      const isClean =
        skipped.length === 0 && conflicts.length === 0 && clashes.length === 0;
      const nextState: SyncState = {
        version: 1,
        branch,
        commit: isClean ? finalCommit : null,
        files: nextFiles,
      };

      if (
        plan.length > 0 ||
        state.commit !== nextState.commit ||
        Object.keys(changedBases).length > 0
      ) {
        await store.commit(nextState, changedBases);
      }

      if (bootstrapFile !== null) {
        if (!uploaded.includes(bootstrapFile.path)) {
          uploaded.unshift(bootstrapFile.path);
        }
        if (finalMessage === null) {
          finalMessage = bootstrapFile.message;
        }
      }

      return {
        ok: true,
        commit: finalCommit,
        message: finalMessage,
        uploaded,
        downloaded,
        deletedLocal,
        merged,
        conflicts,
        skipped,
        caseClashes: clashes,
      };
    }

    return {
      ok: false,
      error: "busy",
      message:
        "Another device pushed changes at the same time. Please try syncing again.",
    };
  } catch (err: unknown) {
    if (err instanceof RemoteError) {
      return { ok: false, error: err.kind, message: err.message };
    }
    return {
      ok: false,
      error: "other",
      message:
        err instanceof Error && err.message
          ? err.message
          : "Sync failed with an unexpected error.",
    };
  }
}
