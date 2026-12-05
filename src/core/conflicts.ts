import { diffComm } from "node-diff3";
import { isSyncedPath } from "./sync-plan";
import type { SyncConflict } from "./sync-run";

export const CONFLICTS_PATH = "conflicts.json";

export interface StoredConflict {
  path: string;
  kind: "merge" | "add-add";
  remoteSha: string;
  remoteText: string;
  detectedAt: string;
}

export type ConflictChoice = "mine" | "theirs" | "both";

export interface Resolution {
  writes: { path: string; text: string }[];
  base: { path: string; sha: string; text: string };
}

export interface DiffLine {
  text: string;
  changed: boolean;
}

const SHA_RE = /^[0-9a-f]{40}$/;

function comparePlain(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Local timestamp formatted as "YYYY-MM-DD HHMM", e.g. "2026-12-06 0905". */
export function conflictStamp(d: Date): string {
  const yyyy = String(d.getFullYear()).padStart(4, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}${min}`;
}

/** "<parent>/<Title> (conflict <stamp>).md", with " (2)", " (3)"… if taken (ignoring capitals). */
export function conflictCopyPath(
  path: string,
  now: Date,
  existing: string[],
): string {
  const slash = path.lastIndexOf("/");
  const prefix = slash === -1 ? "" : path.slice(0, slash + 1);
  const fileName = slash === -1 ? path : path.slice(slash + 1);

  const hasMd = fileName.toLowerCase().endsWith(".md");
  const title = hasMd ? fileName.slice(0, -3) : fileName;
  const ext = hasMd ? fileName.slice(-3) : "";

  const stamp = conflictStamp(now);
  const taken = new Set(existing.map((p) => p.toLowerCase()));

  const first = `${prefix}${title} (conflict ${stamp})${ext}`;
  if (!taken.has(first.toLowerCase())) {
    return first;
  }

  let n = 2;
  while (true) {
    const candidate = `${prefix}${title} (conflict ${stamp}) (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    n += 1;
  }
}

/**
 * In every case the base for `path` becomes GitHub's version, so the next sync sees only this device's change:
 * mine -> no writes (the next sync uploads mine);
 * theirs -> write theirs over the page;
 * both -> write theirs to the copy path.
 */
export function resolveConflict(
  c: StoredConflict,
  choice: ConflictChoice,
  now: Date,
  existing: string[],
): Resolution {
  const base = {
    path: c.path,
    sha: c.remoteSha,
    text: c.remoteText,
  };

  if (choice === "mine") {
    return { writes: [], base };
  }
  if (choice === "theirs") {
    return {
      writes: [{ path: c.path, text: c.remoteText }],
      base,
    };
  }
  return {
    writes: [
      {
        path: conflictCopyPath(c.path, now, existing),
        text: c.remoteText,
      },
    ],
    base,
  };
}

/** The latest sync's conflicts, sorted by path, keeping detectedAt for paths already listed. */
export function updateConflicts(
  old: StoredConflict[],
  fromSync: SyncConflict[],
  now: Date,
): StoredConflict[] {
  const seenAt = new Map<string, string>();
  for (const item of old) {
    seenAt.set(item.path, item.detectedAt);
  }

  const nowIso = now.toISOString();
  const next: StoredConflict[] = fromSync.map((c) => ({
    path: c.path,
    kind: c.kind,
    remoteSha: c.remoteSha,
    remoteText: c.remoteText,
    detectedAt: seenAt.get(c.path) ?? nowIso,
  }));

  next.sort((a, b) => comparePlain(a.path, b.path));
  return next;
}

export function parseConflicts(text: string | null): StoredConflict[] {
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: StoredConflict[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.path !== "string" || !isSyncedPath(obj.path)) {
      continue;
    }
    if (obj.kind !== "merge" && obj.kind !== "add-add") {
      continue;
    }
    if (typeof obj.remoteSha !== "string" || !SHA_RE.test(obj.remoteSha)) {
      continue;
    }
    if (typeof obj.remoteText !== "string") {
      continue;
    }
    if (typeof obj.detectedAt !== "string" || obj.detectedAt.length === 0) {
      continue;
    }
    out.push({
      path: obj.path,
      kind: obj.kind,
      remoteSha: obj.remoteSha,
      remoteText: obj.remoteText,
      detectedAt: obj.detectedAt,
    });
  }
  return out;
}

export function serializeConflicts(cs: StoredConflict[]): string {
  return `${JSON.stringify(cs, null, 2)}\n`;
}

/**
 * Line-by-line diff of `remoteText` against `localText` for the Compare panel.
 * Every line in `remoteText` is returned in order with `changed: true` when it differs from `localText`.
 */
export function diffRemoteLines(
  localText: string,
  remoteText: string,
): DiffLine[] {
  const localLines = localText.split("\n");
  const remoteLines = remoteText.split("\n");
  const chunks = diffComm(localLines, remoteLines);

  const out: DiffLine[] = [];
  for (const chunk of chunks) {
    if (chunk.common) {
      for (const line of chunk.common) {
        out.push({ text: line, changed: false });
      }
    } else {
      for (const line of chunk.buffer2) {
        out.push({ text: line, changed: true });
      }
    }
  }
  return out;
}
