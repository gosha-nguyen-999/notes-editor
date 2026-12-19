import type { FileSystem } from "./fs";
import { isSameOrInside, remapPath } from "./page-paths";
import type { TreeNode } from "./pages";

export const PAGE_ICONS_PATH = ".notes-editor/icons.json";

const MAX_ICON_CODEPOINTS = 32;

export type SvgIconId =
  | "book"
  | "calendar"
  | "check"
  | "code"
  | "folder"
  | "home"
  | "inbox"
  | "lightbulb"
  | "list"
  | "lock"
  | "mail"
  | "music"
  | "pen"
  | "pin"
  | "rocket"
  | "sparkles"
  | "star"
  | "target"
  | "users"
  | "wallet";

export interface PageIconsData {
  version: 1;
  icons: Record<string, string>;
}

export interface EmojiCatalogItem {
  emoji: string;
  label: string;
  keywords: readonly string[];
}

export interface SvgIconCatalogItem {
  id: SvgIconId;
  label: string;
  keywords: readonly string[];
}

export const SVG_ICON_CATALOG: readonly SvgIconCatalogItem[] = [
  { id: "book", label: "Book", keywords: ["read", "study", "docs", "wiki", "library"] },
  { id: "calendar", label: "Calendar", keywords: ["date", "schedule", "plan", "week", "event"] },
  { id: "check", label: "Check", keywords: ["todo", "task", "done", "complete", "checklist"] },
  { id: "code", label: "Code", keywords: ["dev", "programming", "tech", "script", "engineering"] },
  { id: "folder", label: "Folder", keywords: ["project", "group", "archive", "files", "directory"] },
  { id: "home", label: "Home", keywords: ["house", "dashboard", "index", "start", "personal"] },
  { id: "inbox", label: "Inbox", keywords: ["capture", "tray", "triage", "incoming", "quick"] },
  { id: "lightbulb", label: "Lightbulb", keywords: ["idea", "brainstorm", "insight", "tip", "thought"] },
  { id: "list", label: "List", keywords: ["outline", "notes", "bullets", "agenda", "index"] },
  { id: "lock", label: "Lock", keywords: ["private", "secret", "security", "password", "vault"] },
  { id: "mail", label: "Mail", keywords: ["email", "message", "contact", "letter", "draft"] },
  { id: "music", label: "Music", keywords: ["audio", "song", "playlist", "media", "sound"] },
  { id: "pen", label: "Pen", keywords: ["write", "journal", "diary", "draft", "blog", "edit"] },
  { id: "pin", label: "Pin", keywords: ["important", "sticky", "bookmark", "reference", "top"] },
  { id: "rocket", label: "Rocket", keywords: ["launch", "ship", "startup", "release", "sprint"] },
  { id: "sparkles", label: "Sparkles", keywords: ["ai", "magic", "new", "highlight", "polish"] },
  { id: "star", label: "Star", keywords: ["favorite", "key", "featured", "best", "priority"] },
  { id: "target", label: "Target", keywords: ["goal", "okr", "focus", "milestone", "objective"] },
  { id: "users", label: "People", keywords: ["team", "meeting", "contacts", "group", "1on1"] },
  { id: "wallet", label: "Wallet", keywords: ["money", "finance", "budget", "expenses", "bills"] },
];

export const EMOJI_CATALOG: readonly EmojiCatalogItem[] = [
  // Planning & Productivity
  { emoji: "📅", label: "Calendar", keywords: ["date", "schedule", "plan", "week"] },
  { emoji: "✅", label: "Check mark", keywords: ["todo", "done", "task", "checklist"] },
  { emoji: "📌", label: "Pushpin", keywords: ["pin", "important", "bookmark"] },
  { emoji: "🎯", label: "Target", keywords: ["goal", "focus", "okr", "milestone"] },
  { emoji: "📋", label: "Clipboard", keywords: ["list", "plan", "agenda", "notes"] },
  { emoji: "🗂️", label: "Card index", keywords: ["folder", "organize", "archive", "tabs"] },
  { emoji: "📥", label: "Inbox", keywords: ["capture", "incoming", "triage"] },
  { emoji: "⏰", label: "Alarm clock", keywords: ["time", "reminder", "deadline"] },
  { emoji: "🔥", label: "Fire", keywords: ["hot", "urgent", "streak", "focus"] },
  { emoji: "⚡", label: "Lightning", keywords: ["fast", "quick", "energy", "sprint"] },
  // Study & Writing
  { emoji: "📝", label: "Memo", keywords: ["note", "write", "draft", "journal"] },
  { emoji: "📚", label: "Books", keywords: ["study", "reading", "library", "learn"] },
  { emoji: "📖", label: "Open book", keywords: ["read", "book", "docs", "guide"] },
  { emoji: "✏️", label: "Pencil", keywords: ["edit", "write", "sketch", "draft"] },
  { emoji: "🧠", label: "Brain", keywords: ["think", "knowledge", "study", "memory"] },
  { emoji: "💡", label: "Light bulb", keywords: ["idea", "insight", "tip", "brainstorm"] },
  { emoji: "🔬", label: "Microscope", keywords: ["science", "research", "lab", "study"] },
  { emoji: "🎓", label: "Graduation cap", keywords: ["school", "course", "degree", "exam"] },
  { emoji: "🧮", label: "Abacus", keywords: ["math", "maths", "numbers", "calc"] },
  { emoji: "🗣️", label: "Speaking", keywords: ["language", "english", "practice", "speech"] },
  // Work & Tech
  { emoji: "💼", label: "Briefcase", keywords: ["work", "job", "office", "career"] },
  { emoji: "💻", label: "Laptop", keywords: ["code", "dev", "computer", "tech"] },
  { emoji: "🚀", label: "Rocket", keywords: ["launch", "ship", "release", "project"] },
  { emoji: "🛠️", label: "Tools", keywords: ["build", "fix", "engineering", "setup"] },
  { emoji: "🔧", label: "Wrench", keywords: ["config", "settings", "workshop", "fix"] },
  { emoji: "📊", label: "Bar chart", keywords: ["data", "metrics", "report", "analytics"] },
  { emoji: "🤝", label: "Handshake", keywords: ["meeting", "client", "team", "deal"] },
  { emoji: "📣", label: "Megaphone", keywords: ["announcement", "marketing", "pitch"] },
  { emoji: "🔒", label: "Lock", keywords: ["private", "security", "vault", "secret"] },
  { emoji: "🌐", label: "Globe", keywords: ["web", "internet", "travel", "world"] },
  // Life, Health & Creative
  { emoji: "🏠", label: "House", keywords: ["home", "family", "living", "personal"] },
  { emoji: "⭐", label: "Star", keywords: ["favorite", "important", "featured"] },
  { emoji: "✨", label: "Sparkles", keywords: ["new", "clean", "polish", "ai"] },
  { emoji: "🌱", label: "Seedling", keywords: ["growth", "habit", "garden", "fresh"] },
  { emoji: "🏃", label: "Running", keywords: ["fitness", "workout", "health", "sport"] },
  { emoji: "🍳", label: "Cooking", keywords: ["food", "recipe", "meal", "kitchen"] },
  { emoji: "✈️", label: "Airplane", keywords: ["travel", "trip", "flight", "vacation"] },
  { emoji: "💰", label: "Money bag", keywords: ["finance", "budget", "savings", "money"] },
  { emoji: "🎵", label: "Musical note", keywords: ["music", "playlist", "song", "audio"] },
  { emoji: "🎨", label: "Palette", keywords: ["design", "art", "creative", "ui"] },
  { emoji: "📷", label: "Camera", keywords: ["photo", "image", "media", "memories"] },
  { emoji: "❤️", label: "Heart", keywords: ["love", "health", "family", "favorite"] },
  { emoji: "🧭", label: "Compass", keywords: ["roadmap", "direction", "guide", "explore"] },
  { emoji: "📦", label: "Package", keywords: ["archive", "shipping", "bundle", "inventory"] },
];

const SVG_ICON_IDS = new Set<string>(SVG_ICON_CATALOG.map((item) => item.id));

export function svgIconId(value: string | null | undefined): SvgIconId | null {
  if (typeof value !== "string" || !value.startsWith("svg:")) {
    return null;
  }
  const id = value.slice(4);
  return SVG_ICON_IDS.has(id) ? (id as SvgIconId) : null;
}

export function isSvgIcon(value: string | null | undefined): boolean {
  return svgIconId(value) !== null;
}

function sanitizeIconValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  return Array.from(trimmed).slice(0, MAX_ICON_CODEPOINTS).join("");
}

export function emptyPageIcons(): PageIconsData {
  return { version: 1, icons: {} };
}

/** Never throws: missing, empty, or malformed JSON returns `emptyPageIcons()`. */
export function parsePageIcons(text: string | null): PageIconsData {
  if (text === null || text === "") {
    return emptyPageIcons();
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyPageIcons();
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return emptyPageIcons();
  }

  const obj = raw as Record<string, unknown>;
  const icons: Record<string, string> = {};

  if (
    typeof obj.icons === "object" &&
    obj.icons !== null &&
    !Array.isArray(obj.icons)
  ) {
    for (const [key, val] of Object.entries(
      obj.icons as Record<string, unknown>,
    )) {
      if (typeof key !== "string" || key.trim().length === 0) continue;
      if (typeof val !== "string") continue;
      const clean = sanitizeIconValue(val);
      if (clean.length > 0) {
        icons[key] = clean;
      }
    }
  }

  return { version: 1, icons };
}

/** Deterministic serialization with sorted keys for clean sync diffs. */
export function serializePageIcons(data: PageIconsData): string {
  const sortedIcons: Record<string, string> = {};
  for (const key of Object.keys(data.icons).sort()) {
    const clean = sanitizeIconValue(data.icons[key] ?? "");
    if (key.trim().length > 0 && clean.length > 0) {
      sortedIcons[key] = clean;
    }
  }
  return JSON.stringify({ version: 1, icons: sortedIcons }, null, 2) + "\n";
}

export function getPageIcon(data: PageIconsData, path: string): string | null {
  const val = data.icons[path];
  return typeof val === "string" && val.length > 0 ? val : null;
}

/** Immutable setter; `null` or whitespace-only removes the entry. */
export function setPageIcon(
  data: PageIconsData,
  path: string,
  icon: string | null,
): PageIconsData {
  const next: Record<string, string> = { ...data.icons };
  if (path.trim().length === 0) {
    return { version: 1, icons: next };
  }
  const clean = icon === null ? "" : sanitizeIconValue(icon);
  if (clean.length === 0) {
    delete next[path];
  } else {
    next[path] = clean;
  }
  return { version: 1, icons: next };
}

/** Remaps `from` and every descendant `from/*` to `to`. */
export function remapPageIconsInside(
  data: PageIconsData,
  from: string,
  to: string,
): PageIconsData {
  const next: Record<string, string> = {};
  for (const [p, icon] of Object.entries(data.icons)) {
    next[remapPath(p, from, to)] = icon;
  }
  return { version: 1, icons: next };
}

/** Copies icon for `from` (and descendants when `includeSubPages` is true) to `to`. */
export function copyPageIconsInside(
  data: PageIconsData,
  from: string,
  to: string,
  includeSubPages: boolean,
): PageIconsData {
  const next: Record<string, string> = { ...data.icons };
  for (const [p, icon] of Object.entries(data.icons)) {
    if (p === from) {
      next[to] = icon;
    } else if (includeSubPages && isSameOrInside(p, from)) {
      next[remapPath(p, from, to)] = icon;
    }
  }
  return { version: 1, icons: next };
}

/** Drops `path` and every descendant `path/*`. */
export function forgetPageIconsInside(
  data: PageIconsData,
  path: string,
): PageIconsData {
  const next: Record<string, string> = {};
  for (const [p, icon] of Object.entries(data.icons)) {
    if (!isSameOrInside(p, path)) {
      next[p] = icon;
    }
  }
  return { version: 1, icons: next };
}

function collectTreePaths(nodes: TreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectTreePaths(node.children, out);
    }
  }
}

/** Removes icon entries whose page paths no longer exist in `tree`. */
export function prunePageIconsToTree(
  data: PageIconsData,
  tree: TreeNode[],
): PageIconsData {
  const valid = new Set<string>();
  collectTreePaths(tree, valid);
  const next: Record<string, string> = {};
  for (const [p, icon] of Object.entries(data.icons)) {
    if (valid.has(p)) {
      next[p] = icon;
    }
  }
  return { version: 1, icons: next };
}

export function filterIconCatalog(query: string): {
  emojis: EmojiCatalogItem[];
  svgs: SvgIconCatalogItem[];
} {
  const q = query.trim().toLowerCase();
  if (q === "") {
    return {
      emojis: [...EMOJI_CATALOG],
      svgs: [...SVG_ICON_CATALOG],
    };
  }

  const emojis = EMOJI_CATALOG.filter(
    (item) =>
      item.emoji.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
  const svgs = SVG_ICON_CATALOG.filter(
    (item) =>
      item.id.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
  return { emojis, svgs };
}

export class PageIconsStore {
  private readonly fs: FileSystem;
  private readonly file: string;

  constructor(fs: FileSystem, file: string = PAGE_ICONS_PATH) {
    this.fs = fs;
    this.file = file;
  }

  async load(): Promise<PageIconsData> {
    try {
      if ((await this.fs.exists(this.file)) !== "file") {
        return emptyPageIcons();
      }
      const text = await this.fs.readText(this.file);
      return parsePageIcons(text);
    } catch {
      return emptyPageIcons();
    }
  }

  async save(data: PageIconsData): Promise<void> {
    await this.fs.writeText(this.file, serializePageIcons(data));
  }
}
