import type { FileSystem } from "./fs";
import {
  isSyncedPath,
  parseSyncState,
  serializeSyncState,
  type SyncState,
} from "./sync-plan";

const SYNC_STATE_PATH = "sync-state.json";
const SYNC_BASE_DIR = "sync-base";

function baseFilePath(relPath: string): string {
  if (!isSyncedPath(relPath)) {
    throw new Error(`Invalid synced path: ${relPath}`);
  }
  return `${SYNC_BASE_DIR}/${relPath}`;
}

async function removeRecursive(fs: FileSystem, path: string): Promise<void> {
  const kind = await fs.exists(path);
  if (kind === null) return;
  if (kind === "file") {
    await fs.remove(path);
    return;
  }
  const entries = await fs.list(path);
  for (const entry of entries) {
    await removeRecursive(fs, `${path}/${entry.name}`);
  }
  await fs.remove(path);
}

async function tidyEmptyBaseDirs(
  deviceFs: FileSystem,
  fullBasePath: string,
): Promise<void> {
  let dir = fullBasePath;
  while (true) {
    const idx = dir.lastIndexOf("/");
    if (idx === -1) break;
    dir = dir.slice(0, idx);
    if (dir === "" || dir === SYNC_BASE_DIR) {
      if (dir === SYNC_BASE_DIR) {
        if ((await deviceFs.exists(dir)) === "dir") {
          const entries = await deviceFs.list(dir);
          if (entries.length === 0) {
            await deviceFs.remove(dir);
          }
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

export class SyncStore {
  private readonly deviceFs: FileSystem;

  constructor(deviceFs: FileSystem) {
    this.deviceFs = deviceFs;
  }

  async load(branch: string): Promise<SyncState | null> {
    const kind = await this.deviceFs.exists(SYNC_STATE_PATH);
    if (kind === null) {
      return parseSyncState(null, branch);
    }
    if (kind !== "file") {
      return null;
    }
    try {
      const text = await this.deviceFs.readText(SYNC_STATE_PATH);
      return parseSyncState(text, branch);
    } catch {
      return null;
    }
  }

  async readBase(path: string): Promise<string | null> {
    if (!isSyncedPath(path)) return null;
    const full = `${SYNC_BASE_DIR}/${path}`;
    if ((await this.deviceFs.exists(full)) !== "file") {
      return null;
    }
    return this.deviceFs.readText(full);
  }

  /**
   * Writes base copies first and `sync-state.json` last, so a crash in between
   * leaves the old state intact and the next sync safely redoes the work.
   * Passing `null` deletes a base copy.
   */
  async commit(
    newState: SyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void> {
    for (const [rel, text] of Object.entries(changedBases)) {
      const full = baseFilePath(rel);
      if (text === null) {
        if ((await this.deviceFs.exists(full)) === "file") {
          await this.deviceFs.remove(full);
          await tidyEmptyBaseDirs(this.deviceFs, full);
        }
      } else {
        await this.deviceFs.writeText(full, text);
      }
    }

    await this.deviceFs.writeText(SYNC_STATE_PATH, serializeSyncState(newState));
  }

  /**
   * Updates one file's base SHA and base text while keeping `commit: null`
   * (used when resolving a conflict so the next sync sees only this device's choice).
   */
  async setBase(
    branch: string,
    path: string,
    sha: string,
    text: string,
  ): Promise<void> {
    const state = await this.load(branch);
    if (state === null) {
      throw new Error("Sync data is damaged.");
    }
    const nextState: SyncState = {
      ...state,
      commit: null,
      files: {
        ...state.files,
        [path]: sha,
      },
    };
    await this.commit(nextState, { [path]: text });
  }

  /** Deletes `sync-state.json` and `sync-base/` so the next sync starts from an empty base. */
  async reset(): Promise<void> {
    if ((await this.deviceFs.exists(SYNC_STATE_PATH)) !== null) {
      await removeRecursive(this.deviceFs, SYNC_STATE_PATH);
    }
    if ((await this.deviceFs.exists(SYNC_BASE_DIR)) !== null) {
      await removeRecursive(this.deviceFs, SYNC_BASE_DIR);
    }
  }
}
