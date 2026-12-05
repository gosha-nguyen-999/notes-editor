import { getCurrentWindow } from "@tauri-apps/api/window";
import type { FileSystem } from "../core/fs";
import { TauriFileSystem } from "./tauri-fs";

const sharedNotesFs: FileSystem = new TauriFileSystem();

export function notesFileSystem(): FileSystem {
  return sharedNotesFs;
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
