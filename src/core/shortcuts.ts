export type CommandGroup =
  | "Format"
  | "Lists"
  | "Pages"
  | "Navigation"
  | "Other";

export interface Command {
  id: string;
  label: string;
  group: CommandGroup;
  key: string | null;
  android?: false;
}

export const COMMANDS: readonly Command[] = [
  // Format
  { id: "bold", label: "Bold", group: "Format", key: "Ctrl+B" },
  { id: "italic", label: "Italic", group: "Format", key: "Ctrl+I" },
  { id: "strike", label: "Strikethrough", group: "Format", key: "Ctrl+Shift+X" },
  { id: "link", label: "Insert or edit link", group: "Format", key: "Ctrl+K" },
  { id: "heading1", label: "Heading 1", group: "Format", key: "Ctrl+Alt+1" },
  { id: "heading2", label: "Heading 2", group: "Format", key: "Ctrl+Alt+2" },
  { id: "heading3", label: "Heading 3", group: "Format", key: "Ctrl+Alt+3" },
  { id: "normalText", label: "Normal text", group: "Format", key: "Ctrl+Alt+0" },
  { id: "toggle", label: "Toggle block", group: "Format", key: "Ctrl+Shift+." },
  { id: "insertDate", label: "Insert today's date", group: "Format", key: "Alt+D" },

  // Lists
  { id: "checkbox", label: "Toggle checkbox", group: "Lists", key: "Ctrl+Enter" },
  { id: "numberedList", label: "Numbered list", group: "Lists", key: "Ctrl+Shift+7" },
  { id: "bulletList", label: "Bulleted list", group: "Lists", key: "Ctrl+Shift+8" },
  { id: "checkboxList", label: "Checkbox list", group: "Lists", key: "Ctrl+Shift+9" },
  { id: "moveUp", label: "Move list item up", group: "Lists", key: "Alt+Up" },
  { id: "moveDown", label: "Move list item down", group: "Lists", key: "Alt+Down" },

  // Pages
  { id: "newPage", label: "New page", group: "Pages", key: "Alt+N" },
  { id: "newChildPage", label: "New sub-page", group: "Pages", key: "Alt+Shift+N" },
  {
    id: "capture",
    label: "Instant capture",
    group: "Pages",
    key: "Ctrl+Alt+N",
    android: false,
  },
  { id: "sync", label: "Sync now", group: "Pages", key: "Ctrl+S" },

  // Navigation
  { id: "switcher", label: "Quick switcher", group: "Navigation", key: "Ctrl+P" },
  {
    id: "searchAll",
    label: "Search all pages",
    group: "Navigation",
    key: "Ctrl+Shift+F",
  },
  { id: "find", label: "Find in page", group: "Navigation", key: "Ctrl+F" },
  { id: "replace", label: "Find and replace", group: "Navigation", key: "Ctrl+H" },
  { id: "back", label: "Back", group: "Navigation", key: "Alt+[" },
  { id: "forward", label: "Forward", group: "Navigation", key: "Alt+]" },

  // Other
  {
    id: "pastePlain",
    label: "Paste as plain text",
    group: "Other",
    key: "Ctrl+Shift+V",
  },
  {
    id: "cheatSheet",
    label: "Keyboard shortcuts",
    group: "Other",
    key: "Ctrl+/",
  },
] as const;

export const RESERVED_KEYS: readonly string[] = [
  "Ctrl+A",
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+Y",
  "Ctrl+Z",
  "Ctrl+Shift+Z",
] as const;

const RESERVED_SET = new Set<string>(RESERVED_KEYS);

const PUNCTUATION_KEYS = new Set([
  "[",
  "]",
  ".",
  ",",
  "/",
  ";",
  "'",
  "-",
  "=",
  "`",
  "\\",
]);

const NAMED_KEY_MAP: Record<string, string> = {
  enter: "Enter",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  esc: "Esc",
  escape: "Esc",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
};

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Period: ".",
  Comma: ",",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Backslash: "\\",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Tab: "Tab",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Escape: "Esc",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

function isFKey(key: string): boolean {
  return /^F([1-9]|1[0-2])$/.test(key);
}

function parseSingleKey(raw: string): string | null {
  if (raw.length === 1) {
    const ch = raw;
    if (/^[a-z]$/i.test(ch)) return ch.toUpperCase();
    if (/^[0-9]$/.test(ch)) return ch;
    if (PUNCTUATION_KEYS.has(ch)) return ch;
    return null;
  }
  const low = raw.toLowerCase();
  const fMatch = /^f([1-9]|1[0-2])$/.exec(low);
  if (fMatch) return `F${fMatch[1]}`;
  return NAMED_KEY_MAP[low] ?? null;
}

/** "shift+ctrl+x" → "Ctrl+Shift+X"; null if invalid. Keys: A–Z, 0–9, F1–F12, [ ] . , / ; ' - = ` \,
 *  Enter Tab Space Backspace Delete Esc Up Down Left Right Home End PageUp PageDown. Needs Ctrl or Alt except F-keys.
 *  "Mod" and "Cmd" mean Ctrl. */
export function normalizeKey(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;

  const rawParts = trimmed.split("+");
  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey: string | null = null;

  for (const part of rawParts) {
    const token = part.trim();
    if (token.length === 0) return null;
    const low = token.toLowerCase();

    if (
      low === "ctrl" ||
      low === "control" ||
      low === "mod" ||
      low === "cmd" ||
      low === "meta"
    ) {
      if (hasCtrl) return null;
      hasCtrl = true;
    } else if (low === "alt") {
      if (hasAlt) return null;
      hasAlt = true;
    } else if (low === "shift") {
      if (hasShift) return null;
      hasShift = true;
    } else {
      if (mainKey !== null) return null;
      const parsed = parseSingleKey(token);
      if (parsed === null) return null;
      mainKey = parsed;
    }
  }

  if (mainKey === null) return null;
  if (!isFKey(mainKey) && !hasCtrl && !hasAlt) return null;

  const out: string[] = [];
  if (hasCtrl) out.push("Ctrl");
  if (hasAlt) out.push("Alt");
  if (hasShift) out.push("Shift");
  out.push(mainKey);
  return out.join("+");
}

export interface KeyInput {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altGraph: boolean;
}

/** By event.code; Meta counts as Ctrl; null for AltGr (event.getModifierState("AltGraph")), lone modifiers, unknown keys. */
export function keyFromEvent(e: KeyInput): string | null {
  if (e.altGraph) return null;

  let mainKey: string | null = null;
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) {
    mainKey = letter[1];
  } else {
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (digit) {
      mainKey = digit[1];
    } else {
      const fKey = /^F([1-9]|1[0-2])$/.exec(e.code);
      if (fKey) {
        mainKey = `F${fKey[1]}`;
      } else {
        mainKey = CODE_TO_KEY[e.code] ?? null;
      }
    }
  }

  if (mainKey === null) return null;
  const hasCtrl = e.ctrlKey || e.metaKey;
  if (!isFKey(mainKey) && !hasCtrl && !e.altKey) return null;

  const out: string[] = [];
  if (hasCtrl) out.push("Ctrl");
  if (e.altKey) out.push("Alt");
  if (e.shiftKey) out.push("Shift");
  out.push(mainKey);
  return out.join("+");
}

/** Convert a browser KeyboardEvent to a canonical shortcut string, safely ignoring AltGr. */
export function keyFromKeyboardEvent(e: KeyboardEvent): string | null {
  const altGraph =
    typeof e.getModifierState === "function" &&
    e.getModifierState("AltGraph");
  return keyFromEvent({
    code: e.code,
    ctrlKey: e.ctrlKey,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    altGraph,
  });
}

export type Platform = "desktop" | "android";

export interface ShortcutProblem {
  command: string;
  value: string;
  reason: "unknown-command" | "invalid" | "reserved" | "clash";
  other?: string;
}

export interface ResolvedShortcuts {
  byCommand: Record<string, string | null>;
  byKey: Map<string, string>;
  problems: ShortcutProblem[];
}

/** User keys win over defaults; between two user keys the command listed first keeps it. "" or null turns a command off. */
export function resolveShortcuts(
  overrides: Record<string, string | null>,
  platform: Platform,
): ResolvedShortcuts {
  const activeCommands = COMMANDS.filter(
    (c) => platform === "desktop" || c.android !== false,
  );
  const allIds = new Set(COMMANDS.map((c) => c.id));
  const problems: ShortcutProblem[] = [];

  interface Candidate {
    command: Command;
    desired: string | null;
    fromUser: boolean;
  }

  const candidates: Candidate[] = [];
  for (const command of activeCommands) {
    if (Object.prototype.hasOwnProperty.call(overrides, command.id)) {
      const raw = overrides[command.id];
      if (raw === null || raw.trim() === "") {
        candidates.push({ command, desired: null, fromUser: true });
      } else {
        const normalized = normalizeKey(raw);
        if (normalized === null) {
          problems.push({ command: command.id, value: raw, reason: "invalid" });
          candidates.push({ command, desired: command.key, fromUser: false });
        } else if (RESERVED_SET.has(normalized)) {
          problems.push({
            command: command.id,
            value: raw,
            reason: "reserved",
          });
          candidates.push({ command, desired: command.key, fromUser: false });
        } else {
          candidates.push({ command, desired: normalized, fromUser: true });
        }
      }
    } else {
      candidates.push({ command, desired: command.key, fromUser: false });
    }
  }

  for (const key of Object.keys(overrides)) {
    if (!allIds.has(key)) {
      const raw = overrides[key];
      problems.push({
        command: key,
        value: raw === null ? "" : String(raw),
        reason: "unknown-command",
      });
    }
  }

  const byCommand: Record<string, string | null> = {};
  const byKey = new Map<string, string>();

  // Pass 1: user overrides win (first listed command in COMMANDS keeps the key on user-vs-user clash)
  for (const c of candidates) {
    if (!c.fromUser) continue;
    if (c.desired === null) {
      byCommand[c.command.id] = null;
    } else if (byKey.has(c.desired)) {
      const other = byKey.get(c.desired)!;
      byCommand[c.command.id] = null;
      problems.push({
        command: c.command.id,
        value: c.desired,
        reason: "clash",
        other,
      });
    } else {
      byKey.set(c.desired, c.command.id);
      byCommand[c.command.id] = c.desired;
    }
  }

  // Pass 2: defaults fill remaining slots (clashing defaults drop to null)
  for (const c of candidates) {
    if (c.fromUser) continue;
    if (c.desired === null) {
      byCommand[c.command.id] = null;
    } else if (byKey.has(c.desired)) {
      const other = byKey.get(c.desired)!;
      byCommand[c.command.id] = null;
      problems.push({
        command: c.command.id,
        value: c.desired,
        reason: "clash",
        other,
      });
    } else {
      byKey.set(c.desired, c.command.id);
      byCommand[c.command.id] = c.desired;
    }
  }

  return { byCommand, byKey, problems };
}

/** Human-readable explanation of a shortcut problem for the cheat sheet. */
export function describeShortcutProblem(problem: ShortcutProblem): string {
  const labelOf = (id: string) =>
    COMMANDS.find((c) => c.id === id)?.label ?? id;

  switch (problem.reason) {
    case "clash": {
      const loser = labelOf(problem.command);
      const winner = problem.other ? labelOf(problem.other) : "another command";
      return `${problem.value} for ${winner} also belongs to ${loser}; ${loser} has no shortcut now.`;
    }
    case "reserved":
      return `${problem.value} for ${labelOf(problem.command)} is reserved; keeping its default shortcut.`;
    case "invalid":
      return `"${problem.value}" for ${labelOf(problem.command)} is not a valid shortcut; keeping its default.`;
    case "unknown-command":
      return `Unknown shortcut command "${problem.command}" was ignored.`;
  }
}
