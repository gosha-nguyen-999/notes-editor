import { MAX_ATTACHMENT_BYTES } from "./attachments";
import type { FileSystem } from "./fs";
import { GoogleAuthError } from "./google-auth";
import {
  DriveConflictError,
  type DriveFileMeta,
  type DriveRevisionMeta,
  type WorkspaceTreeListing,
} from "./google-drive";
import type { PageHistorySource, PageRevision } from "./page-history";
import {
  caseClashes,
  gitBlobSha,
  gitBlobShaBytes,
  isBinarySyncedPath,
  isPagePath,
  isSyncedPath,
  planSync,
  scanLocal,
  type ShaMap,
} from "./sync-plan";
import {
  MASS_DELETE_MIN,
  type MergeFn,
  type SyncConflict,
  type SyncResult,
} from "./sync-run";

export const DRIVE_SYNC_STATE_PATH = "gdrive-sync-state.json";
const DEFAULT_DRIVE_BASES_DIR = "gdrive-sync-base";

export interface DriveSyncedFileEntry {
  fileId: string;
  localSha: string;
  remoteVersion: string;
  remoteSig: string;
}

export interface DriveSyncState {
  version: 1;
  rootFolderId: string;
  files: Record<string, DriveSyncedFileEntry>;
}

export interface DriveSyncStoreLike {
  load(rootFolderId: string): Promise<DriveSyncState | null>;
  readBase(path: string): Promise<string | null>;
  commit(
    state: DriveSyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void>;
}

/** Narrow client interface satisfied by `GoogleDriveClient` and easily mocked in tests. */
export interface DriveClientLike {
  listWorkspaceTree(rootFolderId: string): Promise<WorkspaceTreeListing>;
  ensureFolderPath(
    rootFolderId: string,
    folderPath: string,
    knownFolders?: Map<string, string>,
  ): Promise<string>;
  uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
    appData?: boolean;
  }): Promise<DriveFileMeta>;
  downloadBytes(fileId: string): Promise<Uint8Array>;
  updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta>;
  trashFile(fileId: string): Promise<void>;
  listFileRevisions(fileId: string): Promise<DriveRevisionMeta[]>;
  downloadRevisionText(fileId: string, revisionId: string): Promise<string>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

function comparePlain(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function emptyDriveSyncState(rootFolderId: string): DriveSyncState {
  return {
    version: 1,
    rootFolderId,
    files: {},
  };
}

export function parseDriveSyncState(
  text: string | null,
  expectedRootFolderId: string,
): DriveSyncState | null {
  if (text === null) {
    return null;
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
  if (
    typeof obj.rootFolderId !== "string" ||
    obj.rootFolderId.length === 0 ||
    obj.rootFolderId !== expectedRootFolderId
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

  const files: Record<string, DriveSyncedFileEntry> = {};
  for (const [path, rawEntry] of Object.entries(
    obj.files as Record<string, unknown>,
  )) {
    if (!isSyncedPath(path)) return null;
    if (
      typeof rawEntry !== "object" ||
      rawEntry === null ||
      Array.isArray(rawEntry)
    ) {
      return null;
    }
    const entry = rawEntry as Record<string, unknown>;
    if (
      typeof entry.fileId !== "string" ||
      entry.fileId.length === 0 ||
      typeof entry.localSha !== "string" ||
      entry.localSha.length === 0 ||
      typeof entry.remoteVersion !== "string" ||
      entry.remoteVersion.length === 0 ||
      typeof entry.remoteSig !== "string" ||
      entry.remoteSig.length === 0
    ) {
      return null;
    }
    files[path] = {
      fileId: entry.fileId,
      localSha: entry.localSha,
      remoteVersion: entry.remoteVersion,
      remoteSig: entry.remoteSig,
    };
  }

  return {
    version: 1,
    rootFolderId: obj.rootFolderId,
    files,
  };
}

export function serializeDriveSyncState(state: DriveSyncState): string {
  const sortedFiles: Record<string, DriveSyncedFileEntry> = {};
  for (const key of Object.keys(state.files).sort(comparePlain)) {
    sortedFiles[key] = state.files[key];
  }
  return (
    JSON.stringify(
      {
        version: 1,
        rootFolderId: state.rootFolderId,
        files: sortedFiles,
      },
      null,
      2,
    ) + "\n"
  );
}

export function driveRemoteSignature(meta: DriveFileMeta): string {
  if (meta.md5Checksum && meta.md5Checksum.length > 0) {
    return `md5:${meta.md5Checksum}`;
  }
  if (meta.version && meta.version.length > 0) {
    return `ver:${meta.version}`;
  }
  if (meta.modifiedTime && meta.modifiedTime.length > 0) {
    return `mod:${meta.modifiedTime}`;
  }
  return `id:${meta.id}`;
}

async function tidyEmptyBaseDirs(
  deviceFs: FileSystem,
  basesDir: string,
  fullBasePath: string,
): Promise<void> {
  let dir = fullBasePath;
  while (true) {
    const idx = dir.lastIndexOf("/");
    if (idx === -1) break;
    dir = dir.slice(0, idx);
    if (dir === "" || dir === basesDir) {
      if (dir === basesDir && (await deviceFs.exists(dir)) === "dir") {
        const entries = await deviceFs.list(dir);
        if (entries.length === 0) {
          await deviceFs.remove(dir);
        }
      }
      break;
    }
    if ((await deviceFs.exists(dir)) !== "dir") break;
    const entries = await deviceFs.list(dir);
    if (entries.length === 0) {
      await deviceFs.remove(dir);
    } else {
      break;
    }
  }
}

export class FileDriveSyncStore implements DriveSyncStoreLike {
  private readonly deviceFs: FileSystem;
  private readonly statePath: string;
  private readonly basesDir: string;

  constructor(
    deviceFs: FileSystem,
    statePath = DRIVE_SYNC_STATE_PATH,
    basesDir = DEFAULT_DRIVE_BASES_DIR,
  ) {
    this.deviceFs = deviceFs;
    this.statePath = statePath;
    this.basesDir = basesDir;
  }

  private baseFilePath(relPath: string): string {
    if (!isSyncedPath(relPath)) {
      throw new Error(`Invalid synced path: ${relPath}`);
    }
    return `${this.basesDir}/${relPath}`;
  }

  async load(rootFolderId: string): Promise<DriveSyncState | null> {
    const kind = await this.deviceFs.exists(this.statePath);
    if (kind !== "file") {
      return null;
    }
    try {
      const text = await this.deviceFs.readText(this.statePath);
      return parseDriveSyncState(text, rootFolderId);
    } catch {
      return null;
    }
  }

  async readBase(path: string): Promise<string | null> {
    if (!isSyncedPath(path)) return null;
    const full = `${this.basesDir}/${path}`;
    if ((await this.deviceFs.exists(full)) !== "file") {
      return null;
    }
    return this.deviceFs.readText(full);
  }

  async commit(
    state: DriveSyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void> {
    for (const [rel, text] of Object.entries(changedBases)) {
      const full = this.baseFilePath(rel);
      if (text === null) {
        if ((await this.deviceFs.exists(full)) === "file") {
          await this.deviceFs.remove(full);
          await tidyEmptyBaseDirs(this.deviceFs, this.basesDir, full);
        }
      } else {
        await this.deviceFs.writeText(full, text);
      }
    }

    await this.deviceFs.writeText(
      this.statePath,
      serializeDriveSyncState(state),
    );
  }

  /** Deletes `gdrive-sync-state.json` and `gdrive-sync-base/` so the next sync starts fresh. */
  async reset(): Promise<void> {
    const removeRecursive = async (p: string): Promise<void> => {
      const kind = await this.deviceFs.exists(p);
      if (kind === null) return;
      if (kind === "file") {
        await this.deviceFs.remove(p);
        return;
      }
      const entries = await this.deviceFs.list(p);
      for (const entry of entries) {
        await removeRecursive(`${p}/${entry.name}`);
      }
      await this.deviceFs.remove(p);
    };
    if ((await this.deviceFs.exists(this.statePath)) !== null) {
      await removeRecursive(this.statePath);
    }
    if ((await this.deviceFs.exists(this.basesDir)) !== null) {
      await removeRecursive(this.basesDir);
    }
  }
}

async function readLocalBytes(
  fs: FileSystem,
  path: string,
): Promise<Uint8Array> {
  if (fs.readBytes) {
    return fs.readBytes(path);
  }
  return textEncoder.encode(await fs.readText(path));
}

async function writeLocalBytes(
  fs: FileSystem,
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  if (fs.writeBytes) {
    await fs.writeBytes(path, bytes);
  } else {
    await fs.writeText(path, textDecoder.decode(bytes));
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

function splitParentAndName(path: string): { parentDir: string; name: string } {
  const slash = path.lastIndexOf("/");
  if (slash === -1) {
    return { parentDir: "", name: path };
  }
  return {
    parentDir: path.slice(0, slash),
    name: path.slice(slash + 1),
  };
}

function mimeTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".md")) return "text/markdown";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".txt")) return "text/plain";
  return "application/octet-stream";
}

function mapDriveSyncError(err: unknown): Extract<SyncResult, { ok: false }> {
  if (err instanceof GoogleAuthError) {
    switch (err.kind) {
      case "offline":
        return {
          ok: false,
          error: "offline",
          message:
            "Couldn't reach Google Drive. Check your internet connection.",
        };
      case "invalid-grant":
      case "invalid-client":
        return {
          ok: false,
          error: "auth",
          message:
            "Google sign-in expired or was revoked. Sign in again to continue syncing.",
        };
      case "rate-limited":
        return {
          ok: false,
          error: "rate-limited",
          message:
            "Google Drive rate limit reached. Wait a moment and try again.",
        };
      default:
        return {
          ok: false,
          error: "other",
          message: "Google authentication failed. Please try again.",
        };
    }
  }

  if (err instanceof TypeError) {
    return {
      ok: false,
      error: "offline",
      message: "Couldn't reach Google Drive. Check your internet connection.",
    };
  }

  const status =
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof (err as { status?: unknown }).status === "number"
      ? (err as { status: number }).status
      : undefined;

  const rawMsg = err instanceof Error ? err.message : "";
  const statusMatch =
    status ??
    (() => {
      const m = rawMsg.match(/\bHTTP\s+(\d{3})\b/i);
      return m ? Number(m[1]) : undefined;
    })();

  if (statusMatch === 401) {
    return {
      ok: false,
      error: "auth",
      message:
        "Google Drive rejected the session. Sign in again to continue syncing.",
    };
  }
  if (statusMatch === 429) {
    return {
      ok: false,
      error: "rate-limited",
      message: "Google Drive rate limit reached. Wait a moment and try again.",
    };
  }
  if (statusMatch === 404) {
    return {
      ok: false,
      error: "not-found",
      message: "The Google Drive notes folder could not be found.",
    };
  }
  if (/network|fetch|offline|ECONN|ENOTFOUND|ETIMEDOUT/i.test(rawMsg)) {
    return {
      ok: false,
      error: "offline",
      message: "Couldn't reach Google Drive. Check your internet connection.",
    };
  }

  return {
    ok: false,
    error: "other",
    message: "Google Drive sync failed. Please try again.",
  };
}

export async function runDriveSync(opts: {
  fs: FileSystem;
  store: DriveSyncStoreLike;
  client: DriveClientLike;
  rootFolderId: string;
  merge: MergeFn;
  allowMassDelete?: boolean;
}): Promise<SyncResult> {
  const {
    fs,
    store,
    client,
    rootFolderId,
    merge,
    allowMassDelete = false,
  } = opts;

  try {
    // 1. Load state (or start fresh)
    const loaded = await store.load(rootFolderId);
    const state = loaded ?? emptyDriveSyncState(rootFolderId);

    // 2. Scan local files & list remote workspace
    const rawLocal = await scanLocal(fs);
    const listing = await client.listWorkspaceTree(rootFolderId);

    const remoteFiles = new Map<string, DriveFileMeta>();
    for (const [path, meta] of listing.files.entries()) {
      if (isSyncedPath(path)) {
        remoteFiles.set(path, meta);
      }
    }

    const clashes = caseClashes([...remoteFiles.keys()]);
    const clashSet = new Set<string>(clashes.flat());

    // 3. Synthesize 3-way ShaMap views for planSync
    const baseView: ShaMap = {};
    const localView: ShaMap = {};
    const remoteView: ShaMap = {};

    for (const [path, sha] of Object.entries(rawLocal)) {
      if (!clashSet.has(path)) {
        localView[path] = sha;
      }
    }

    for (const [path, entry] of Object.entries(state.files)) {
      if (clashSet.has(path)) continue;
      baseView[path] = entry.localSha;
      const remoteMeta = remoteFiles.get(path);
      if (remoteMeta) {
        const sig = driveRemoteSignature(remoteMeta);
        remoteView[path] =
          sig === entry.remoteSig ? entry.localSha : `remote:${sig}`;
      }
    }

    for (const [path, remoteMeta] of remoteFiles.entries()) {
      if (clashSet.has(path)) continue;
      if (!(path in state.files)) {
        remoteView[path] = `remote:${driveRemoteSignature(remoteMeta)}`;
      }
    }

    const plan = planSync(baseView, localView, remoteView);

    // 4. Mass-delete guard
    const remotePageCount = Object.keys(remoteView).filter(isPagePath).length;
    const deletingPages = plan
      .filter(
        (item) => item.action === "delete-remote" && isPagePath(item.path),
      )
      .map((item) => item.path.slice(0, -3))
      .sort(comparePlain);

    if (
      !allowMassDelete &&
      deletingPages.length >= MASS_DELETE_MIN &&
      deletingPages.length * 2 > remotePageCount
    ) {
      const uploadingCount = plan.filter(
        (item) => item.action === "upload" && isPagePath(item.path),
      ).length;
      return {
        ok: false,
        error: "mass-delete",
        message: `This sync would delete ${deletingPages.length} of ${remotePageCount} pages on Google Drive. Delete them?`,
        deletingPages,
        uploadingCount,
      };
    }

    // 5. Execute plan safely
    const uploaded: string[] = [];
    const downloaded: string[] = [];
    const deletedLocal: string[] = [];
    const merged: string[] = [];
    const conflicts: SyncConflict[] = [];
    const skipped: string[] = [];

    const nextFiles: Record<string, DriveSyncedFileEntry> = { ...state.files };
    const changedBases: Record<string, string | null> = {};

    for (const item of plan) {
      const { path, action } = item;
      const isBinary = isBinarySyncedPath(path);

      switch (action) {
        case "upload": {
          let bytes: Uint8Array;
          let text: string | null = null;
          let localSha: string;

          if (isBinary) {
            bytes = await readLocalBytes(fs, path);
            if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
              skipped.push(path);
              break;
            }
            localSha = await gitBlobShaBytes(bytes);
          } else {
            text = await fs.readText(path);
            bytes = textEncoder.encode(text);
            localSha = await gitBlobSha(text);
          }

          const mimeType = mimeTypeForPath(path);
          const existingRemote = remoteFiles.get(path);
          let uploadedMeta: DriveFileMeta;

          if (existingRemote) {
            try {
              uploadedMeta = await client.updateFileChecked({
                fileId: existingRemote.id,
                mimeType,
                content: bytes,
                expectedVersion: existingRemote.version ?? "1",
              });
            } catch (err) {
              if (err instanceof DriveConflictError) {
                skipped.push(path);
                break;
              }
              throw err;
            }
          } else {
            const { parentDir, name } = splitParentAndName(path);
            const parentId = await client.ensureFolderPath(
              rootFolderId,
              parentDir,
              listing.folders,
            );
            uploadedMeta = await client.uploadFile({
              name,
              mimeType,
              content: bytes,
              parentId,
            });
          }

          nextFiles[path] = {
            fileId: uploadedMeta.id,
            localSha,
            remoteVersion: uploadedMeta.version ?? "1",
            remoteSig: driveRemoteSignature(uploadedMeta),
          };
          if (!isBinary && text !== null) {
            changedBases[path] = text;
          }
          uploaded.push(path);
          break;
        }

        case "download": {
          const remoteMeta = remoteFiles.get(path);
          if (!remoteMeta) break;

          const remoteBytes = await client.downloadBytes(remoteMeta.id);

          // Re-verify local file hasn't changed while downloading
          const curSha = await hashLocalFile(fs, path);
          if (curSha !== localView[path]) {
            skipped.push(path);
            break;
          }

          if (isBinary) {
            await writeLocalBytes(fs, path, remoteBytes);
            const localSha = await gitBlobShaBytes(remoteBytes);
            nextFiles[path] = {
              fileId: remoteMeta.id,
              localSha,
              remoteVersion: remoteMeta.version ?? "1",
              remoteSig: driveRemoteSignature(remoteMeta),
            };
          } else {
            const remoteText = textDecoder.decode(remoteBytes);
            await fs.writeText(path, remoteText);
            const localSha = await gitBlobSha(remoteText);
            nextFiles[path] = {
              fileId: remoteMeta.id,
              localSha,
              remoteVersion: remoteMeta.version ?? "1",
              remoteSig: driveRemoteSignature(remoteMeta),
            };
            changedBases[path] = remoteText;
          }
          downloaded.push(path);
          break;
        }

        case "delete-remote": {
          const remoteMeta = remoteFiles.get(path);
          if (remoteMeta) {
            await client.trashFile(remoteMeta.id);
          }
          delete nextFiles[path];
          if (!isBinary) {
            changedBases[path] = null;
          }
          break;
        }

        case "delete-local": {
          const entry = state.files[path];
          const expectedSha = entry?.localSha ?? localView[path];
          const curKind = await fs.exists(path);
          const curSha =
            curKind === "file" ? await hashLocalFile(fs, path) : undefined;

          if (curSha !== expectedSha) {
            if (curSha !== undefined) {
              skipped.push(path);
              break;
            }
            // Already deleted locally
            delete nextFiles[path];
            if (!isBinary) {
              changedBases[path] = null;
            }
            deletedLocal.push(path);
            break;
          }

          if (curKind === "file") {
            await fs.remove(path);
          }
          delete nextFiles[path];
          if (!isBinary) {
            changedBases[path] = null;
          }
          deletedLocal.push(path);
          break;
        }

        case "same": {
          const localSha = localView[path];
          if (localSha === undefined) {
            delete nextFiles[path];
            if (!isBinary) {
              changedBases[path] = null;
            }
          } else {
            const remoteMeta = remoteFiles.get(path);
            if (remoteMeta) {
              nextFiles[path] = {
                fileId: remoteMeta.id,
                localSha,
                remoteVersion: remoteMeta.version ?? "1",
                remoteSig: driveRemoteSignature(remoteMeta),
              };
            }
            if (!isBinary) {
              changedBases[path] = await fs.readText(path);
            }
          }
          break;
        }

        case "merge": {
          const remoteMeta = remoteFiles.get(path);
          if (!remoteMeta) break;
          const remoteSig = driveRemoteSignature(remoteMeta);

          if (isBinary) {
            conflicts.push({
              path,
              kind: "merge",
              remoteSha: remoteSig,
              remoteText: "",
            });
            break;
          }

          const [baseText, localText, remoteBytes] = await Promise.all([
            store.readBase(path),
            fs.readText(path),
            client.downloadBytes(remoteMeta.id),
          ]);
          const remoteText = textDecoder.decode(remoteBytes);

          const mergedText = merge(baseText ?? "", localText, remoteText);
          if (mergedText === null) {
            conflicts.push({
              path,
              kind: "merge",
              remoteSha: remoteSig,
              remoteText,
            });
            break;
          }

          // Re-check local SHA before modifying remote/local
          const curSha = await hashLocalFile(fs, path);
          if (curSha !== localView[path]) {
            skipped.push(path);
            break;
          }

          let updatedMeta: DriveFileMeta;
          try {
            updatedMeta = await client.updateFileChecked({
              fileId: remoteMeta.id,
              mimeType: mimeTypeForPath(path),
              content: textEncoder.encode(mergedText),
              expectedVersion: remoteMeta.version ?? "1",
            });
          } catch (err) {
            if (err instanceof DriveConflictError) {
              skipped.push(path);
              break;
            }
            throw err;
          }

          await fs.writeText(path, mergedText);
          const mergedSha = await gitBlobSha(mergedText);
          nextFiles[path] = {
            fileId: updatedMeta.id,
            localSha: mergedSha,
            remoteVersion: updatedMeta.version ?? "1",
            remoteSig: driveRemoteSignature(updatedMeta),
          };
          changedBases[path] = mergedText;
          merged.push(path);
          break;
        }

        case "add-add": {
          const remoteMeta = remoteFiles.get(path);
          if (!remoteMeta) break;
          const remoteSig = driveRemoteSignature(remoteMeta);
          const remoteText = isBinary
            ? ""
            : textDecoder.decode(await client.downloadBytes(remoteMeta.id));
          conflicts.push({
            path,
            kind: "add-add",
            remoteSha: remoteSig,
            remoteText,
          });
          break;
        }

        case "keep-local": {
          // Edited locally, deleted remotely — preserve local as a conflict
          conflicts.push({
            path,
            kind: "merge",
            remoteSha: "",
            remoteText: "",
          });
          break;
        }

        case "keep-remote": {
          // Deleted locally, edited remotely — report conflict without overwriting local
          const remoteMeta = remoteFiles.get(path);
          if (!remoteMeta) break;
          const remoteSig = driveRemoteSignature(remoteMeta);
          const remoteText = isBinary
            ? ""
            : textDecoder.decode(await client.downloadBytes(remoteMeta.id));
          conflicts.push({
            path,
            kind: "merge",
            remoteSha: remoteSig,
            remoteText,
          });
          break;
        }
      }
    }

    await pruneEmptyParents(fs, deletedLocal);

    // 6. Commit state
    const nextState: DriveSyncState = {
      version: 1,
      rootFolderId,
      files: nextFiles,
    };
    await store.commit(nextState, changedBases);

    return {
      ok: true,
      commit: null,
      message: null,
      uploaded,
      downloaded,
      deletedLocal,
      merged,
      conflicts,
      skipped,
      caseClashes: clashes,
    };
  } catch (err) {
    return mapDriveSyncError(err);
  }
}

export function createDriveHistorySource(opts: {
  client: DriveClientLike;
  rootFolderId: string;
  /** Optional lookup from repoPath -> Drive fileId (e.g. from loaded DriveSyncState) before falling back to listing. */
  getFileId?: (repoPath: string) => Promise<string | null> | string | null;
}): PageHistorySource {
  const { client, rootFolderId, getFileId } = opts;

  async function resolveFileId(repoPath: string): Promise<string | null> {
    if (getFileId) {
      const known = await getFileId(repoPath);
      if (known) return known;
    }
    const listing = await client.listWorkspaceTree(rootFolderId);
    return listing.files.get(repoPath)?.id ?? null;
  }

  return {
    async listRevisions(
      repoPath: string,
      limit = 30,
    ): Promise<PageRevision[]> {
      const fileId = await resolveFileId(repoPath);
      if (!fileId) return [];

      const raw = await client.listFileRevisions(fileId);
      const newestFirst = [...raw].reverse().slice(0, Math.max(0, limit));
      return newestFirst.map((rev) => ({
        id: rev.id,
        shortId: rev.id.slice(0, 7),
        date: rev.modifiedTime,
        message: "Saved on Google Drive",
        author:
          rev.lastModifyingUser?.displayName ||
          rev.lastModifyingUser?.emailAddress ||
          "",
      }));
    },

    async readRevision(
      repoPath: string,
      revisionId: string,
    ): Promise<string | null> {
      const fileId = await resolveFileId(repoPath);
      if (!fileId) return null;
      return client.downloadRevisionText(fileId, revisionId);
    },
  };
}
