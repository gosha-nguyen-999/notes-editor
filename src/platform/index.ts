import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  interpretRepoResponse,
  type AccessResult,
  type RepoRef,
} from "../core/account";
import type { FileSystem } from "../core/fs";
import { isBlockedAttachmentFile } from "../editor/attachments-editor";
import { isBlockedLink } from "../editor/links";
import { TauriFileSystem } from "./tauri-fs";

export const BLOCKED_LINK_MESSAGE = "This kind of link can't be opened.";
export const BLOCKED_ATTACHMENT_MESSAGE =
  "This file type can't be opened directly.";

const sharedNotesFs: FileSystem = new TauriFileSystem("notes");
const sharedDeviceFs: FileSystem = new TauriFileSystem("device");

export function notesFileSystem(): FileSystem {
  return sharedNotesFs;
}

export function deviceFileSystem(): FileSystem {
  return sharedDeviceFs;
}

/** Runs `handler` when the desktop main window hides to the system tray. */
export async function onMainWindowHidden(
  handler: () => Promise<void> | void,
): Promise<() => void> {
  try {
    return await listen("main-window-hidden", () => {
      void Promise.resolve(handler()).catch((err: unknown) => {
        console.error("Failed during hide handler:", err);
      });
    });
  } catch {
    return () => {};
  }
}

/** Runs `handler` when the desktop app receives a Quit request (tray Quit or window close without tray). */
export async function onQuitRequested(
  handler: () => Promise<void> | void,
): Promise<() => void> {
  try {
    return await listen("app-quit-requested", () => {
      void Promise.resolve(handler()).catch((err: unknown) => {
        console.error("Failed during quit handler:", err);
      });
    });
  } catch {
    return () => {};
  }
}

/** Completes a pending quit on desktop (exits the app immediately). */
export async function confirmQuit(): Promise<void> {
  try {
    await invoke("confirm_quit");
  } catch {
    // Rust fallback timer exits if invoke fails
  }
}

/** Cancels a pending quit on desktop (e.g. while showing a save-failure prompt). */
export async function cancelQuit(): Promise<void> {
  try {
    await invoke("cancel_quit");
  } catch {
    // Ignore outside Tauri
  }
}

/** Opens an external URL in the default browser or system app. Blocks file:, javascript: and data: links. */
export async function openExternal(href: string): Promise<void> {
  const trimmed = href.trim();
  if (!trimmed || isBlockedLink(trimmed)) {
    throw new Error(BLOCKED_LINK_MESSAGE);
  }
  await invoke("open_external", { href: trimmed });
}

export interface GoogleOAuthLoopbackResult {
  callbackUrl: string;
  redirectUri: string;
}

/**
 * Starts a temporary 127.0.0.1 loopback HTTP server in the native layer, opens the
 * Google OAuth URL (with `__REDIRECT_URI__` replaced), and resolves with the callback URL.
 */
export async function runGoogleOAuthLoopback(
  authUrlTemplate: string,
  timeoutSecs?: number,
): Promise<GoogleOAuthLoopbackResult> {
  return invoke<GoogleOAuthLoopbackResult>("google_oauth_loopback", {
    authUrlTemplate,
    timeoutSecs: timeoutSecs ?? null,
  });
}

/** Safely opens a local `<Page>/.assets/<file>` attachment in the system default app, blocking executables. */
export async function openAttachment(repoPath: string): Promise<void> {
  if (isBlockedAttachmentFile(repoPath)) {
    throw new Error(BLOCKED_ATTACHMENT_MESSAGE);
  }
  await invoke("open_attachment", { path: repoPath });
}

/** Copies plain text to the system clipboard. */
export async function copyText(text: string): Promise<void> {
  // 1. Native Tauri clipboard manager (works reliably without WebView focus/user activation)
  try {
    await invoke("write_clipboard_text", { text });
    return;
  } catch {
    // Fall through to browser clipboard APIs
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document !== "undefined") {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

/** Copies both HTML (`text/html`) and readable plain text (`text/plain`) to the system clipboard. */
export async function copyFormatted(html: string, text: string): Promise<void> {
  if (html === "" && text === "") {
    await copyText("");
    return;
  }

  // 1. Native Tauri clipboard manager (works on Windows and Android even after async reads)
  try {
    await invoke("write_clipboard_html", { html, altText: text });
    return;
  } catch {
    // Fall through to browser clipboard APIs
  }

  // 2. Async Clipboard API
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard?.write &&
    typeof ClipboardItem !== "undefined"
  ) {
    try {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return;
    } catch {
      // Fall through to execCommand copy event
    }
  }

  // 3. Fallback: document copy listener + execCommand("copy")
  if (typeof document !== "undefined") {
    let copied = false;
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      e.clipboardData.setData("text/html", html);
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
      copied = true;
    };
    document.addEventListener("copy", onCopy, true);
    try {
      const ok = document.execCommand("copy");
      if (ok && copied) {
        return;
      }
    } finally {
      document.removeEventListener("copy", onCopy, true);
    }
  }

  throw new Error("Couldn't copy to the clipboard.");
}

/** Reads plain text from the system clipboard via the native layer, or null if unavailable. */
export async function readClipboardText(): Promise<string | null> {
  try {
    return await invoke<string>("read_clipboard_text");
  } catch {
    return null;
  }
}

/** Returns the active notes folder path for display, or null if none is chosen yet. */
export async function getNotesRoot(): Promise<string | null> {
  return invoke<string | null>("get_notes_root");
}

/** Returns the legacy `<app data>/notes` folder path if it exists and has pages (desktop only). */
export async function getLegacyNotesRoot(): Promise<string | null> {
  return invoke<string | null>("get_legacy_notes_root");
}

/** Validates, persists, and activates a new notes folder; returns its display path. */
export async function setNotesRoot(path: string): Promise<string> {
  return invoke<string>("set_notes_root", { path });
}

/** Opens the native desktop folder picker, returning the chosen display path or null if cancelled. */
export async function pickNotesFolder(
  initialDir?: string | null,
): Promise<string | null> {
  return invoke<string | null>("pick_notes_folder", {
    initialDir: initialDir ?? null,
  });
}

/** Registers (or unregisters when null) the global instant-capture shortcut on desktop. */
export async function registerCaptureShortcut(
  key: string | null,
): Promise<void> {
  await invoke("register_capture_shortcut", { key });
}

/** Shows the desktop instant-capture box. */
export async function openCaptureWindow(): Promise<void> {
  await invoke("open_capture_window");
}

/** Hides the desktop instant-capture box. */
export async function hideCaptureWindow(): Promise<void> {
  await invoke("hide_capture_window");
}

/** Brings the main window to the foreground (unhiding from tray if needed). */
export async function openMainWindow(): Promise<void> {
  await invoke("open_main_window");
}

/** Notifies the main window that a capture was appended to `pagePath` (e.g. "Inbox" or "Work/Inbox"). */
export async function notifyInboxCaptured(pagePath: string): Promise<void> {
  await invoke("notify_inbox_captured", { pagePath });
}

/** Listens for capture-open events in the capture window. */
export async function onCaptureOpen(
  handler: (triggeredMs: number) => void,
): Promise<() => void> {
  try {
    return await listen<number>("capture-open", (ev) => {
      handler(typeof ev.payload === "number" ? ev.payload : Date.now());
    });
  } catch {
    return () => {};
  }
}

/** Listens for inbox-captured events in the main window. */
export async function onInboxCaptured(
  handler: (pagePath: string) => void,
): Promise<() => void> {
  try {
    return await listen<string>("inbox-captured", (ev) => {
      if (typeof ev.payload === "string") {
        handler(ev.payload);
      }
    });
  } catch {
    return () => {};
  }
}

/** Stores a GitHub token in the OS secure store (Windows Credential Manager / Android Keystore). */
export async function saveToken(
  accountKey: string,
  token: string,
): Promise<void> {
  await invoke("token_save", { accountKey, token });
}

/** Loads a stored GitHub token, or null if absent / unreadable after restore. */
export async function loadToken(accountKey: string): Promise<string | null> {
  return invoke<string | null>("token_load", { accountKey });
}

/** Removes a stored GitHub token from the OS secure store. */
export async function clearToken(accountKey: string): Promise<void> {
  await invoke("token_clear", { accountKey });
}

/** Returns the OS computer hostname on Windows, or null elsewhere. */
export async function getDeviceHostname(): Promise<string | null> {
  try {
    return await invoke<string | null>("get_device_hostname");
  } catch {
    return null;
  }
}

export type NotificationPermission = "granted" | "denied" | "prompt";

/** Checks Android notification permission state without prompting. */
export async function getReminderPermission(): Promise<NotificationPermission> {
  try {
    const state = await invoke<string>("reminder_permission_state");
    if (state === "granted" || state === "denied" || state === "prompt") {
      return state;
    }
    return "denied";
  } catch {
    return "denied";
  }
}

/** Requests Android notification permission (Android 13+). */
export async function requestReminderPermission(): Promise<NotificationPermission> {
  try {
    const state = await invoke<string>("reminder_request_permission");
    if (state === "granted" || state === "denied" || state === "prompt") {
      return state;
    }
    return "denied";
  } catch {
    return "denied";
  }
}

/** Schedules (replacing any earlier) sync reminder notification on Android. */
export async function scheduleSyncReminder(
  at: Date,
  text: string,
): Promise<void> {
  await invoke("reminder_schedule", {
    atIso: at.toISOString(),
    text,
  });
}

/** Cancels any scheduled or delivered sync reminder notification on Android. */
export async function cancelSyncReminder(): Promise<void> {
  try {
    await invoke("reminder_cancel");
  } catch {
    // Non-fatal
  }
}

/** Opens the app's system notification settings screen on Android. */
export async function openNotificationSettings(): Promise<void> {
  await invoke("open_notification_settings");
}

export interface PickedImageFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

function pickFiles(accept?: string, multiple = true): Promise<PickedImageFile[]> {
  if (typeof document === "undefined") {
    return Promise.resolve([]);
  }
  return new Promise<PickedImageFile[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (accept) {
      input.accept = accept;
    }
    input.multiple = multiple;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.opacity = "0";
    input.style.pointerEvents = "none";

    let settled = false;
    const cleanup = () => {
      window.removeEventListener("focus", onWindowFocus);
      input.remove();
    };
    const finish = (files: PickedImageFile[]) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(files);
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([]);
        }
      }, 350);
    };

    input.addEventListener("cancel", () => {
      finish([]);
    });

    input.addEventListener("change", () => {
      const list = input.files ? Array.from(input.files) : [];
      if (list.length === 0) {
        finish([]);
        return;
      }
      void Promise.all(
        list.map(async (file) => ({
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      ).then(
        (picked) => finish(picked),
        () => finish([]),
      );
    });

    document.body.appendChild(input);
    window.addEventListener("focus", onWindowFocus);
    input.click();
  });
}

/** Opens the system file picker for supported raster images and returns their raw bytes. */
export function pickImageFiles(): Promise<PickedImageFile[]> {
  return pickFiles(
    "image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif",
  );
}

/** Opens the system file picker for any attachment file and returns raw bytes. */
export function pickAttachmentFiles(): Promise<PickedImageFile[]> {
  return pickFiles();
}

/** Opens the system file picker for a single Notion `.zip` export and returns its bytes, or null if cancelled. */
export async function pickNotionZipFile(): Promise<PickedImageFile | null> {
  const files = await pickFiles(
    ".zip,application/zip,application/x-zip-compressed",
    false,
  );
  return files[0] ?? null;
}

/** Checks GitHub repo access using GET /repos/{owner}/{repo} with the given token. */
export async function checkGitHubRepoAccess(
  ref: RepoRef,
  token: string,
): Promise<AccessResult> {
  const url = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  } catch {
    return interpretRepoResponse(null);
  }

  let body: {
    default_branch?: unknown;
    permissions?: { push?: unknown } | null;
    size?: unknown;
  } | null = null;
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = null;
  }

  const remainingHeader = response.headers.get("x-ratelimit-remaining");
  const rateLimitRemaining =
    remainingHeader !== null && /^\d+$/.test(remainingHeader.trim())
      ? Number(remainingHeader.trim())
      : null;

  return interpretRepoResponse({
    status: response.status,
    body,
    rateLimitRemaining,
  });
}
