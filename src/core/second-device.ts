import { conflictStamp } from "./conflicts";
import type { FileSystem } from "./fs";
import { cleanPageName, findClash, MAX_NAME_BYTES } from "./names";
import { SETTINGS_PATH } from "./settings";
import { isPagePath, isSyncedPath } from "./sync-plan";

export type RepoKind = "fresh" | "existing" | "foreign";

export const DEVICES_DIR = ".notes-editor/devices";
export const DISCARDED_DIR = "discarded";
export const DISCARDED_DAYS = 30;

const DEVICE_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const DEVICE_ID_LENGTH = 12;
const FORBIDDEN_REPLACE_RE = /[\\/:*?"<>|\u0000-\u001F]/g;
const TRAILING_DOTS_AND_SPACES_RE = /[. ]+$/;
const DISCARDED_META_FILE = ".discarded.json";
const DISCARDED_FOLDER_RE =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})(?: \(\d+\))?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DeviceEntry {
  name: string;
  platform: "windows" | "android";
  lastSync: string;
}

export interface StoredDeviceEntry {
  id: string;
  entry: DeviceEntry;
}

function comparePlain(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function isDeviceEntryPath(path: string): boolean {
  if (!path.startsWith(`${DEVICES_DIR}/`)) return false;
  if (!isSyncedPath(path)) return false;
  const rest = path.slice(DEVICES_DIR.length + 1);
  return !rest.includes("/") && rest.endsWith(".json") && rest.length > 5;
}

/**
 * Classifies a remote tree:
 * - "existing" if at least one device entry exists in `.notes-editor/devices/`;
 * - "fresh" if empty, template (`.notes-editor/settings.json` with no device entries), or no markdown pages;
 * - "foreign" if markdown pages exist without any device entries or template settings.
 */
export function classifyRepo(paths: string[]): RepoKind {
  let hasSettings = false;
  let hasPages = false;

  for (const path of paths) {
    if (isDeviceEntryPath(path)) {
      return "existing";
    }
    if (path === SETTINGS_PATH) {
      hasSettings = true;
    } else if (isPagePath(path)) {
      hasPages = true;
    }
  }

  if (hasSettings) {
    return "fresh";
  }
  return hasPages ? "foreign" : "fresh";
}

export function deviceEntryPath(id: string): string {
  return `${DEVICES_DIR}/${id}.json`;
}

export function newDeviceId(random?: () => number): string {
  let out = "";
  if (random) {
    for (let i = 0; i < DEVICE_ID_LENGTH; i++) {
      const r = random();
      const idx = Math.min(
        DEVICE_ID_ALPHABET.length - 1,
        Math.max(0, Math.floor(r * DEVICE_ID_ALPHABET.length)),
      );
      out += DEVICE_ID_ALPHABET[idx];
    }
    return out;
  }

  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    // Rejection sampling avoids modulo bias across the 36-char alphabet
    const limit = 256 - (256 % DEVICE_ID_ALPHABET.length);
    const buf = new Uint8Array(DEVICE_ID_LENGTH * 2);
    while (out.length < DEVICE_ID_LENGTH) {
      crypto.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < DEVICE_ID_LENGTH; i++) {
        if (buf[i] < limit) {
          out += DEVICE_ID_ALPHABET[buf[i] % DEVICE_ID_ALPHABET.length];
        }
      }
    }
    return out;
  }

  for (let i = 0; i < DEVICE_ID_LENGTH; i++) {
    out +=
      DEVICE_ID_ALPHABET[Math.floor(Math.random() * DEVICE_ID_ALPHABET.length)];
  }
  return out;
}

export function parseDeviceEntry(text: string | null): DeviceEntry | null {
  if (text === null) return null;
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
  if (typeof obj.name !== "string") return null;
  const name = obj.name.trim();
  if (!name) return null;

  if (obj.platform !== "windows" && obj.platform !== "android") {
    return null;
  }

  if (
    typeof obj.lastSync !== "string" ||
    obj.lastSync.length === 0 ||
    Number.isNaN(Date.parse(obj.lastSync))
  ) {
    return null;
  }

  return {
    name,
    platform: obj.platform,
    lastSync: obj.lastSync,
  };
}

export function serializeDeviceEntry(e: DeviceEntry): string {
  return (
    JSON.stringify(
      {
        name: e.name,
        platform: e.platform,
        lastSync: e.lastSync,
      },
      null,
      2,
    ) + "\n"
  );
}

/** True when no entry exists yet or `entry.lastSync` is on a different UTC day than `now`. */
export function deviceEntryDue(entry: DeviceEntry | null, now: Date): boolean {
  if (entry === null) return true;
  const prevMs = Date.parse(entry.lastSync);
  if (Number.isNaN(prevMs)) return true;
  const prevDay = new Date(prevMs).toISOString().slice(0, 10);
  const nowDay = now.toISOString().slice(0, 10);
  return prevDay !== nowDay;
}

export function importFolderName(
  deviceName: string,
  existingTopNames: string[],
): string {
  const sanitized = deviceName
    .normalize("NFC")
    .replace(FORBIDDEN_REPLACE_RE, "-")
    .trim()
    .replace(TRAILING_DOTS_AND_SPACES_RE, "");

  const rawBase = `Imported from ${sanitized || "this device"}`;
  const cleaned = cleanPageName(rawBase);
  const base = cleaned.ok ? cleaned.name : "Imported from this device";

  if (findClash(base, existingTopNames) === null) {
    return base;
  }

  const encoder = new TextEncoder();
  let n = 2;
  while (true) {
    const suffix = ` (${n})`;
    let prefix = base;
    while (
      encoder.encode(`${prefix}${suffix}`).length > MAX_NAME_BYTES &&
      prefix.length > 1
    ) {
      prefix = prefix.slice(0, -1).replace(TRAILING_DOTS_AND_SPACES_RE, "");
    }
    const candidate = `${prefix}${suffix}`;
    if (findClash(candidate, existingTopNames) === null) {
      return candidate;
    }
    n += 1;
  }
}

export function planImport(
  localPaths: string[],
  folder: string,
): { from: string; to: string }[] {
  const pages = localPaths
    .filter((p) => isPagePath(p) && p !== `${folder}.md` && !p.startsWith(`${folder}/`))
    .sort(comparePlain);

  return pages.map((from) => ({
    from,
    to: `${folder}/${from}`,
  }));
}

/** Extracts top-level page/folder names from a list of repository paths (ignoring dot entries). */
export function topLevelNamesFromPaths(paths: string[]): string[] {
  const names = new Set<string>();
  for (const p of paths) {
    if (!p || p.startsWith(".")) continue;
    const slash = p.indexOf("/");
    if (slash === -1) {
      if (p.endsWith(".md") && p.length > 3) {
        names.add(p.slice(0, -3));
      } else {
        names.add(p);
      }
    } else {
      names.add(p.slice(0, slash));
    }
  }
  return [...names];
}

/** Reads all valid device entries from `.notes-editor/devices/*.json`. */
export async function readDeviceEntries(
  notesFs: FileSystem,
): Promise<StoredDeviceEntry[]> {
  if ((await notesFs.exists(DEVICES_DIR)) !== "dir") {
    return [];
  }
  const entries = await notesFs.list(DEVICES_DIR);
  const out: StoredDeviceEntry[] = [];
  for (const item of entries) {
    if (item.kind !== "file" || !item.name.endsWith(".json") || item.name.length <= 5) {
      continue;
    }
    const id = item.name.slice(0, -5);
    try {
      const raw = await notesFs.readText(`${DEVICES_DIR}/${item.name}`);
      const parsed = parseDeviceEntry(raw);
      if (parsed !== null) {
        out.push({ id, entry: parsed });
      }
    } catch {
      // Skip unreadable entries
    }
  }
  return out;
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

export function discardedFolderName(now: Date, existing: string[]): string {
  const base = conflictStamp(now);
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) {
    return base;
  }
  let n = 2;
  while (true) {
    const candidate = `${base} (${n})`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    n += 1;
  }
}

/**
 * Copies every local page in `localPagePaths` into `<deviceFs>/discarded/<YYYY-MM-DD HHMM>/`,
 * then removes those pages (and any now-empty parent directories) from `notesFs`.
 */
export async function discardLocalPages(
  notesFs: FileSystem,
  deviceFs: FileSystem,
  localPagePaths: string[],
  now: Date = new Date(),
): Promise<string> {
  const pages = localPagePaths.filter(isPagePath).sort(comparePlain);
  const existing =
    (await deviceFs.exists(DISCARDED_DIR)) === "dir"
      ? (await deviceFs.list(DISCARDED_DIR)).map((e) => e.name)
      : [];
  const folder = discardedFolderName(now, existing);
  const backupDir = `${DISCARDED_DIR}/${folder}`;

  await deviceFs.writeText(
    `${backupDir}/${DISCARDED_META_FILE}`,
    `${JSON.stringify({ discardedAt: now.toISOString(), count: pages.length }, null, 2)}\n`,
  );

  // Copy all pages to the backup folder first before deleting anything from notesFs
  for (const rel of pages) {
    if ((await notesFs.exists(rel)) === "file") {
      const text = await notesFs.readText(rel);
      await deviceFs.writeText(`${backupDir}/${rel}`, text);
    }
  }

  for (const rel of pages) {
    if ((await notesFs.exists(rel)) === "file") {
      await notesFs.remove(rel);
    }
  }
  await pruneEmptyParents(notesFs, pages);

  return backupDir;
}

function parseDiscardedFolderDate(name: string): number | null {
  const match = DISCARDED_FOLDER_RE.exec(name);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const d = new Date(year, month, day, hour, minute);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** Removes discarded-note backups older than DISCARDED_DAYS (30 days) from the device folder. */
export async function purgeExpiredDiscarded(
  deviceFs: FileSystem,
  now: Date = new Date(),
): Promise<number> {
  if ((await deviceFs.exists(DISCARDED_DIR)) !== "dir") {
    return 0;
  }

  const nowMs = now.getTime();
  const cutoffMs = DISCARDED_DAYS * DAY_MS;
  const entries = await deviceFs.list(DISCARDED_DIR);
  let removed = 0;

  for (const entry of entries) {
    if (entry.kind !== "dir") continue;
    const dirPath = `${DISCARDED_DIR}/${entry.name}`;
    let ts: number | null = null;

    const metaPath = `${dirPath}/${DISCARDED_META_FILE}`;
    if ((await deviceFs.exists(metaPath)) === "file") {
      try {
        const parsed = JSON.parse(await deviceFs.readText(metaPath)) as {
          discardedAt?: unknown;
        };
        if (typeof parsed.discardedAt === "string") {
          const parsedMs = Date.parse(parsed.discardedAt);
          if (!Number.isNaN(parsedMs)) {
            ts = parsedMs;
          }
        }
      } catch {
        // Fall back to folder name timestamp
      }
    }

    if (ts === null) {
      ts = parseDiscardedFolderDate(entry.name);
    }
    if (ts !== null && nowMs - ts >= cutoffMs) {
      await removeRecursive(deviceFs, dirPath);
      removed += 1;
    }
  }

  if (removed > 0 && (await deviceFs.exists(DISCARDED_DIR)) === "dir") {
    const remaining = await deviceFs.list(DISCARDED_DIR);
    if (remaining.length === 0) {
      await deviceFs.remove(DISCARDED_DIR);
    }
  }

  return removed;
}
