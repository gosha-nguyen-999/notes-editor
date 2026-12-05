export interface Settings {
  version: 1;
  notesFolder: string;
  listIndent: 2 | 4;
  captureFolder: string;
  shortcuts: {
    desktop: Record<string, string | null>;
    android: Record<string, string | null>;
  };
}

export const SETTINGS_PATH = ".notes-editor/settings.json";

export function defaultSettings(): Settings {
  return {
    version: 1,
    notesFolder: "",
    listIndent: 2,
    captureFolder: "",
    shortcuts: {
      desktop: {},
      android: {},
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFolder(
  raw: unknown,
  field: string,
  warnings: string[],
): string {
  if (typeof raw !== "string") {
    warnings.push(`Invalid ${field} in settings; using default.`);
    return "";
  }
  const normalized = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (normalized.length === 0) {
    return "";
  }
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    warnings.push(`Invalid ${field} "${raw}" in settings; using default.`);
    return "";
  }
  return normalized;
}

/** Never throws; see the tests for which problems warn. Folders use "/" with no leading or trailing "/" and no "..". */
export function parseSettings(
  text: string | null,
): { settings: Settings; warnings: string[] } {
  const defaults = defaultSettings();
  if (text === null || text.trim() === "") {
    return { settings: defaults, warnings: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      settings: defaults,
      warnings: ["Settings file is not valid JSON; using defaults."],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      settings: defaults,
      warnings: ["Settings file must be a JSON object; using defaults."],
    };
  }

  const settings = defaultSettings();
  const warnings: string[] = [];

  if (parsed.version !== undefined) {
    if (
      typeof parsed.version !== "number" ||
      !Number.isInteger(parsed.version) ||
      parsed.version < 1
    ) {
      warnings.push("Invalid settings version; reading as version 1.");
    } else if (parsed.version > 1) {
      warnings.push(
        `Settings file uses version ${parsed.version}; reading supported fields.`,
      );
    }
  }

  if (parsed.notesFolder !== undefined) {
    settings.notesFolder = parseFolder(
      parsed.notesFolder,
      "notesFolder",
      warnings,
    );
  }

  if (parsed.captureFolder !== undefined) {
    settings.captureFolder = parseFolder(
      parsed.captureFolder,
      "captureFolder",
      warnings,
    );
  }

  if (parsed.listIndent !== undefined) {
    if (parsed.listIndent === 2 || parsed.listIndent === 4) {
      settings.listIndent = parsed.listIndent;
    } else {
      warnings.push("Invalid listIndent in settings; must be 2 or 4.");
    }
  }

  if (parsed.shortcuts !== undefined) {
    if (!isPlainObject(parsed.shortcuts)) {
      warnings.push("Invalid shortcuts section in settings; using defaults.");
    } else {
      for (const platform of ["desktop", "android"] as const) {
        const rawMap = parsed.shortcuts[platform];
        if (rawMap === undefined) continue;
        if (!isPlainObject(rawMap)) {
          warnings.push(
            `Invalid shortcuts.${platform} in settings; using defaults.`,
          );
          continue;
        }
        for (const [cmd, val] of Object.entries(rawMap)) {
          if (val === null || typeof val === "string") {
            settings.shortcuts[platform][cmd] = val;
          } else {
            warnings.push(
              `Invalid shortcut value for "${cmd}" in shortcuts.${platform}; ignored.`,
            );
          }
        }
      }
    }
  }

  return { settings, warnings };
}

export function serializeSettings(s: Settings): string {
  return `${JSON.stringify(s, null, 2)}\n`;
}
