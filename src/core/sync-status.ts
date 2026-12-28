import type { SyncResult } from "./sync-run";

export const SYNC_LOG_PATH = "sync-log.json";

/** True when a sync failure requires user action before background auto-sync should run again. */
export function shouldPauseAutoSync(result: SyncResult): boolean {
  return !result.ok && (result.error === "auth" || result.error === "mass-delete");
}

export type SyncStatus =
  | { kind: "not-connected" }
  | { kind: "syncing" }
  | { kind: "offline"; pending: number }
  | { kind: "error"; message: string; needsToken: boolean }
  | { kind: "conflicts"; count: number }
  | { kind: "pending"; pending: number }
  | { kind: "synced" };

export interface StatusInput {
  connected: boolean;
  online: boolean;
  syncing: boolean;
  pending: number;
  conflicts: number;
  lastError: { message: string; needsToken: boolean } | null;
}

/** Priority: not-connected, syncing, offline, error, conflicts, pending, synced. */
export function syncStatus(s: StatusInput): SyncStatus {
  if (!s.connected) return { kind: "not-connected" };
  if (s.syncing) return { kind: "syncing" };
  if (!s.online) return { kind: "offline", pending: s.pending };
  if (s.lastError !== null) {
    return {
      kind: "error",
      message: s.lastError.message,
      needsToken: s.lastError.needsToken,
    };
  }
  if (s.conflicts > 0) return { kind: "conflicts", count: s.conflicts };
  if (s.pending > 0) return { kind: "pending", pending: s.pending };
  return { kind: "synced" };
}

export function statusLabel(s: SyncStatus): string {
  switch (s.kind) {
    case "not-connected":
      return "This device only";
    case "syncing":
      return "Syncing\u2026";
    case "offline":
      return s.pending > 0 ? `Offline (${s.pending} pending)` : "Offline";
    case "error":
      return s.needsToken ? "Error: update token" : "Error";
    case "conflicts":
      return `Conflicts (${s.count})`;
    case "pending":
      return `${s.pending} not synced yet`;
    case "synced":
      return "Synced";
  }
}

export interface EmptyPageState {
  kind: "syncing-empty" | "empty" | "choose";
  title: string;
  subtitle: string | null;
}

export function emptyPageState(params: {
  hasPages: boolean;
  syncing: boolean;
}): EmptyPageState {
  if (!params.hasPages) {
    if (params.syncing) {
      return {
        kind: "syncing-empty",
        title: "Syncing your notes…",
        subtitle:
          "Downloading pages from your account. You can already start a new note.",
      };
    }
    return {
      kind: "empty",
      title: "No pages yet",
      subtitle: "Create your first page to start writing.",
    };
  }
  return {
    kind: "choose",
    title: "Choose a page",
    subtitle: params.syncing ? "Syncing latest changes…" : null,
  };
}

export interface LogEntry {
  at: string;
  ok: boolean;
  summary: string;
  details: string[];
}

export const MAX_LOG = 100;

export function logEntryFor(r: SyncResult, at: Date): LogEntry {
  const iso = at.toISOString();
  if (!r.ok) {
    return {
      at: iso,
      ok: false,
      summary: r.message,
      details: [],
    };
  }

  const details: string[] = [];
  for (const p of r.uploaded) {
    details.push(`Sent ${p}`);
  }
  for (const p of r.downloaded) {
    details.push(`Received ${p}`);
  }
  for (const p of r.deletedLocal) {
    details.push(`Deleted here ${p}`);
  }
  for (const p of r.merged) {
    details.push(`Merged ${p}`);
  }
  for (const c of r.conflicts) {
    details.push(`Conflict ${c.path}`);
  }
  for (const p of r.skipped) {
    details.push(`Skipped (changed while syncing) ${p}`);
  }
  for (const group of r.caseClashes) {
    details.push(
      `Skipped (names differ only in capitals): ${group.join(", ")}`,
    );
  }

  const sent = r.uploaded.length;
  const received = r.downloaded.length + r.deletedLocal.length;
  const merged = r.merged.length;
  const attention = r.conflicts.length + r.skipped.length;

  const mainParts: string[] = [];
  if (sent > 0) mainParts.push(`sent ${sent}`);
  if (received > 0) mainParts.push(`received ${received}`);
  if (merged > 0) mainParts.push(`merged ${merged}`);

  const attentionText =
    attention > 0
      ? attention === 1
        ? "1 page needs attention"
        : `${attention} pages need attention`
      : "";

  let summary: string;
  if (mainParts.length > 0) {
    const joined = mainParts.join(", ");
    const capitalized = joined[0].toUpperCase() + joined.slice(1);
    summary = attentionText ? `${capitalized}; ${attentionText}` : capitalized;
  } else if (attentionText) {
    summary = attentionText;
  } else if (r.caseClashes.length > 0) {
    summary = "Skipped files with clashing names";
  } else if (r.message !== null) {
    summary = r.message;
  } else {
    summary = "Nothing to sync";
  }

  return {
    at: iso,
    ok: true,
    summary,
    details,
  };
}

/** Newest first, at most MAX_LOG entries. */
export function addLogEntry(log: LogEntry[], e: LogEntry): LogEntry[] {
  return [e, ...log].slice(0, MAX_LOG);
}

export function parseSyncLog(text: string | null): LogEntry[] {
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: LogEntry[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.at !== "string" ||
      typeof obj.ok !== "boolean" ||
      typeof obj.summary !== "string" ||
      !Array.isArray(obj.details)
    ) {
      continue;
    }
    const details = obj.details.filter((d): d is string => typeof d === "string");
    out.push({
      at: obj.at,
      ok: obj.ok,
      summary: obj.summary,
      details,
    });
    if (out.length >= MAX_LOG) break;
  }
  return out;
}

export function serializeSyncLog(log: LogEntry[]): string {
  return `${JSON.stringify(log.slice(0, MAX_LOG), null, 2)}\n`;
}

export type Trigger =
  | "start"
  | "focus"
  | "online"
  | "manual"
  | "edit"
  | "leave"
  | "closing";

export const EDIT_DELAY_MS = 45_000;
export const FOCUS_GAP_MS = 10_000;

export class SyncScheduler {
  online = true;
  paused = false;

  private readonly run: () => Promise<void>;
  private readonly now: () => number;
  private running = false;
  private queued = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastStartedAt = -Infinity;

  constructor(
    run: () => Promise<void>,
    now: () => number = () => Date.now(),
  ) {
    this.run = run;
    this.now = now;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get hasTimer(): boolean {
    return this.timer !== null;
  }

  cancelTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  trigger(t: Trigger): void {
    if (t === "online") {
      this.online = true;
    }

    if (t === "manual") {
      this.startOrQueue();
      return;
    }

    if (!this.online || this.paused) {
      return;
    }

    if (t === "edit") {
      this.cancelTimer();
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.online || this.paused) {
          return;
        }
        this.startOrQueue();
      }, EDIT_DELAY_MS);
      return;
    }

    if (t === "focus") {
      if (this.now() - this.lastStartedAt < FOCUS_GAP_MS) {
        return;
      }
      this.startOrQueue();
      return;
    }

    // "start", "online", "leave", "closing"
    this.startOrQueue();
  }

  private startOrQueue(): void {
    this.cancelTimer();
    if (this.running) {
      this.queued = true;
      return;
    }

    this.running = true;
    this.lastStartedAt = this.now();

    void (async () => {
      try {
        await this.run();
      } finally {
        this.running = false;
        if (this.queued) {
          this.queued = false;
          this.startOrQueue();
        }
      }
    })();
  }
}
