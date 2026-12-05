import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { FileSystem } from "../core/fs";
import { isBlockedLink } from "../editor/links";
import { TauriFileSystem } from "./tauri-fs";

export const BLOCKED_LINK_MESSAGE = "This kind of link can't be opened.";

const sharedNotesFs: FileSystem = new TauriFileSystem("notes");
const sharedDeviceFs: FileSystem = new TauriFileSystem("device");

export function notesFileSystem(): FileSystem {
  return sharedNotesFs;
}

export function deviceFileSystem(): FileSystem {
  return sharedDeviceFs;
}

/** Runs `handler` before the desktop window closes, then lets the window close. */
export async function onAppClosing(
  handler: () => Promise<void>,
): Promise<() => void> {
  try {
    return await getCurrentWindow().onCloseRequested(async () => {
      try {
        await handler();
      } catch (err: unknown) {
        console.error("Failed during app close handler:", err);
      }
    });
  } catch (err: unknown) {
    console.error("Could not register window close handler:", err);
    return () => {};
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

/** Copies plain text to the system clipboard. */
export async function copyText(text: string): Promise<void> {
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

/** Reads plain text from the system clipboard via the native layer, or null if unavailable. */
export async function readClipboardText(): Promise<string | null> {
  try {
    return await invoke<string>("read_clipboard_text");
  } catch {
    return null;
  }
}
