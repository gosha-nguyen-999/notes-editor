import { invoke } from "@tauri-apps/api/core";
import type { DirEntry, EntryKind, FileSystem } from "../core/fs";
import { encodeBase64Bytes } from "../core/github-remote";

export type FsRootName = "notes" | "device";

export class TauriFileSystem implements FileSystem {
  private readonly root: FsRootName;

  constructor(root: FsRootName = "notes") {
    this.root = root;
  }

  list(dir: string): Promise<DirEntry[]> {
    return invoke<DirEntry[]>("fs_list", { root: this.root, path: dir });
  }

  exists(path: string): Promise<EntryKind | null> {
    return invoke<EntryKind | null>("fs_exists", { root: this.root, path });
  }

  readText(path: string): Promise<string> {
    return invoke<string>("fs_read_text", { root: this.root, path });
  }

  writeText(path: string, text: string): Promise<void> {
    return invoke<void>("fs_write_text", { root: this.root, path, text });
  }

  rename(from: string, to: string): Promise<void> {
    return invoke<void>("fs_rename", { root: this.root, from, to });
  }

  remove(path: string): Promise<void> {
    return invoke<void>("fs_remove", { root: this.root, path });
  }

  listAll(): Promise<Record<string, DirEntry[]>> {
    return invoke<Record<string, DirEntry[]>>("fs_list_all", {
      root: this.root,
    });
  }

  readManyText(paths: string[]): Promise<Record<string, string>> {
    return invoke<Record<string, string>>("fs_read_many_text", {
      root: this.root,
      paths,
    });
  }

  async readBytes(path: string): Promise<Uint8Array> {
    const buf = await invoke<ArrayBuffer>("fs_read_bytes", {
      root: this.root,
      path,
    });
    return new Uint8Array(buf);
  }

  writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    return invoke<void>("fs_write_bytes", {
      root: this.root,
      path,
      dataBase64: encodeBase64Bytes(bytes),
    });
  }
}
