import type { FileSystem } from "./fs";
import { isSameOrInside, remapPath } from "./page-paths";
import type { TreeNode } from "./pages";

export const MAX_PLACES = 200;
export const DEFAULT_RECENT_LIMIT = 10;
export const DEFAULT_SIDEBAR_WIDTH = 260;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 480;

export interface PagePlace {
  cursor: number;
  scrollTop: number;
}

export interface DeviceState {
  version: 1;
  lastPage: string | null;
  expanded: string[];
  places: ({ path: string } & PagePlace)[];
  sidebarWidth?: number;
  recent?: string[];
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  const rounded = Math.round(width);
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, rounded));
}

export function emptyDeviceState(): DeviceState {
  return {
    version: 1,
    lastPage: null,
    expanded: [],
    places: [],
  };
}

/** Never throws: a missing or broken file gives the empty state; bad entries are dropped (see the tests). */
export function parseDeviceState(text: string | null): DeviceState {
  if (text === null || text === "") {
    return emptyDeviceState();
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyDeviceState();
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return emptyDeviceState();
  }

  const obj = raw as Record<string, unknown>;

  const lastPage =
    typeof obj.lastPage === "string" && obj.lastPage.length > 0
      ? obj.lastPage
      : null;

  const expanded: string[] = [];
  if (Array.isArray(obj.expanded)) {
    const seen = new Set<string>();
    for (const item of obj.expanded) {
      if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        expanded.push(item);
      }
    }
  }

  const places: ({ path: string } & PagePlace)[] = [];
  if (Array.isArray(obj.places)) {
    const seen = new Set<string>();
    for (const item of obj.places) {
      if (places.length >= MAX_PLACES) break;
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        continue;
      }
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.path !== "string" ||
        rec.path.length === 0 ||
        seen.has(rec.path)
      ) {
        continue;
      }
      if (
        typeof rec.cursor !== "number" ||
        !Number.isInteger(rec.cursor) ||
        rec.cursor < 0
      ) {
        continue;
      }
      const scrollTop =
        typeof rec.scrollTop === "number" &&
        Number.isFinite(rec.scrollTop) &&
        rec.scrollTop > 0
          ? rec.scrollTop
          : 0;

      seen.add(rec.path);
      places.push({
        path: rec.path,
        cursor: rec.cursor,
        scrollTop,
      });
    }
  }

  const state: DeviceState = {
    version: 1,
    lastPage,
    expanded,
    places,
  };
  if (typeof obj.sidebarWidth === "number" && Number.isFinite(obj.sidebarWidth)) {
    state.sidebarWidth = clampSidebarWidth(obj.sidebarWidth);
  }
  if (Array.isArray(obj.recent)) {
    const recent: string[] = [];
    const seenRecent = new Set<string>();
    for (const item of obj.recent) {
      if (recent.length >= DEFAULT_RECENT_LIMIT) break;
      if (typeof item === "string" && item.length > 0 && !seenRecent.has(item)) {
        seenRecent.add(item);
        recent.push(item);
      }
    }
    if (recent.length > 0) {
      state.recent = recent;
    }
  }
  return state;
}

export function serializeDeviceState(s: DeviceState): string {
  return JSON.stringify(s);
}

export function setLastPage(s: DeviceState, path: string | null): DeviceState {
  return {
    ...s,
    lastPage: path,
  };
}

export function setExpanded(
  s: DeviceState,
  expanded: ReadonlySet<string>,
): DeviceState {
  return {
    ...s,
    expanded: [...expanded],
  };
}

export function rememberPlace(
  s: DeviceState,
  path: string,
  place: PagePlace,
): DeviceState {
  const cursor =
    Number.isFinite(place.cursor) && place.cursor > 0
      ? Math.floor(place.cursor)
      : 0;
  const scrollTop =
    Number.isFinite(place.scrollTop) && place.scrollTop > 0
      ? place.scrollTop
      : 0;

  const rest = s.places.filter((p) => p.path !== path);
  return {
    ...s,
    places: [{ path, cursor, scrollTop }, ...rest].slice(0, MAX_PLACES),
  };
}

export function placeOf(s: DeviceState, path: string): PagePlace | null {
  const entry = s.places.find((p) => p.path === path);
  if (!entry) return null;
  return { cursor: entry.cursor, scrollTop: entry.scrollTop };
}

export function recordRecent(
  s: DeviceState,
  path: string,
  limit: number = DEFAULT_RECENT_LIMIT,
): DeviceState {
  if (!path || limit <= 0) return s;
  const rest = (s.recent ?? []).filter((p) => p !== path);
  const next = [path, ...rest].slice(0, limit);
  return {
    ...s,
    recent: next,
  };
}

export function removeRecent(s: DeviceState, path: string): DeviceState {
  if (!s.recent) return s;
  const next = s.recent.filter((p) => p !== path);
  if (next.length === 0) {
    const { recent: _omit, ...rest } = s;
    return rest;
  }
  return {
    ...s,
    recent: next,
  };
}

export function clearRecent(s: DeviceState): DeviceState {
  if (!("recent" in s)) return s;
  const { recent: _omit, ...rest } = s;
  return rest;
}

export function setSidebarWidth(
  s: DeviceState,
  width: number | null,
): DeviceState {
  if (width === null) {
    const { sidebarWidth: _omit, ...rest } = s;
    return rest;
  }
  return {
    ...s,
    sidebarWidth: clampSidebarWidth(width),
  };
}

export function remapInside(
  s: DeviceState,
  from: string,
  to: string,
): DeviceState {
  const expanded: string[] = [];
  const seenExpanded = new Set<string>();
  for (const p of s.expanded) {
    const next = remapPath(p, from, to);
    if (!seenExpanded.has(next)) {
      seenExpanded.add(next);
      expanded.push(next);
    }
  }

  const next: DeviceState = {
    version: 1,
    lastPage: s.lastPage === null ? null : remapPath(s.lastPage, from, to),
    expanded,
    places: s.places.map((p) => ({
      ...p,
      path: remapPath(p.path, from, to),
    })),
  };
  if (s.sidebarWidth !== undefined) {
    next.sidebarWidth = s.sidebarWidth;
  }
  if (s.recent !== undefined) {
    const remappedRecent: string[] = [];
    const seenRecent = new Set<string>();
    for (const p of s.recent) {
      const mapped = remapPath(p, from, to);
      if (!seenRecent.has(mapped)) {
        seenRecent.add(mapped);
        remappedRecent.push(mapped);
      }
    }
    if (remappedRecent.length > 0) {
      next.recent = remappedRecent;
    }
  }
  return next;
}

export function forgetInside(s: DeviceState, path: string): DeviceState {
  const next: DeviceState = {
    version: 1,
    lastPage:
      s.lastPage !== null && isSameOrInside(s.lastPage, path)
        ? null
        : s.lastPage,
    expanded: s.expanded.filter((p) => !isSameOrInside(p, path)),
    places: s.places.filter((p) => !isSameOrInside(p.path, path)),
  };
  if (s.sidebarWidth !== undefined) {
    next.sidebarWidth = s.sidebarWidth;
  }
  if (s.recent !== undefined) {
    const keptRecent = s.recent.filter((p) => !isSameOrInside(p, path));
    if (keptRecent.length > 0) {
      next.recent = keptRecent;
    }
  }
  return next;
}

function collectPaths(nodes: TreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectPaths(node.children, out);
    }
  }
}

export function pruneToTree(s: DeviceState, tree: TreeNode[]): DeviceState {
  const valid = new Set<string>();
  collectPaths(tree, valid);

  const next: DeviceState = {
    version: 1,
    lastPage: s.lastPage !== null && valid.has(s.lastPage) ? s.lastPage : null,
    expanded: s.expanded.filter((p) => valid.has(p)),
    places: s.places.filter((p) => valid.has(p.path)),
  };
  if (s.sidebarWidth !== undefined) {
    next.sidebarWidth = s.sidebarWidth;
  }
  if (s.recent !== undefined) {
    const keptRecent = s.recent.filter((p) => valid.has(p));
    if (keptRecent.length > 0) {
      next.recent = keptRecent;
    }
  }
  return next;
}

export class DeviceStateStore {
  private readonly fs: FileSystem;
  private readonly file: string;

  constructor(fs: FileSystem, file = "device-state.json") {
    this.fs = fs;
    this.file = file;
  }

  async load(): Promise<DeviceState> {
    try {
      if ((await this.fs.exists(this.file)) !== "file") {
        return emptyDeviceState();
      }
      const text = await this.fs.readText(this.file);
      return parseDeviceState(text);
    } catch {
      return emptyDeviceState();
    }
  }

  async save(s: DeviceState): Promise<void> {
    await this.fs.writeText(this.file, serializeDeviceState(s));
  }
}
