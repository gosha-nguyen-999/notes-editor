import { invoke } from "@tauri-apps/api/core";
import type { DirEntry, EntryKind, FileSystem } from "../core/fs";

export class TauriFileSystem implements FileSystem {
  list(dir: string): Promise<DirEntry[]> {
    return invoke<DirEntry[]>("fs_list", { path: dir });
  }

  exists(path: string): Promise<EntryKind | null> {
    return invoke<EntryKind | null>("fs_exists", { path });
  }

  readText(path: string): Promise<string> {
    return invoke<string>("fs_read_text", { path });
  }

  writeText(path: string, text: string): Promise<void> {
    return invoke<void>("fs_write_text", { path, text });
  }

  rename(from: string, to: string): Promise<void> {
    return invoke<void>("fs_rename", { from, to });
  }

  remove(path: string): Promise<void> {
    return invoke<void>("fs_remove", { path });
  }
}
