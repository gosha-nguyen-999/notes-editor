import type { FileSystem } from "../core/fs";
import { TauriFileSystem } from "./tauri-fs";

const sharedNotesFs: FileSystem = new TauriFileSystem();

export function notesFileSystem(): FileSystem {
  return sharedNotesFs;
}
