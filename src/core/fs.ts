export type EntryKind = "file" | "dir";

export interface DirEntry {
  name: string;
  kind: EntryKind;
}

/** Paths are relative to the notes folder, use "/" and have no leading or trailing slash. "" is the notes folder itself. */
export interface FileSystem {
  /** Direct children of a folder, any order. A missing folder gives []. */
  list(dir: string): Promise<DirEntry[]>;
  /** "file", "dir" or null if nothing is there. "" is always "dir". */
  exists(path: string): Promise<EntryKind | null>;
  /** Throws if the file is missing. */
  readText(path: string): Promise<string>;
  /** Creates or overwrites the file, creating parent folders as needed. */
  writeText(path: string, text: string): Promise<void>;
  /** Moves a file or a whole folder. Creates the target's parent folders. Throws if `to` already exists. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file or an empty folder. Throws if the folder is not empty or nothing is there. */
  remove(path: string): Promise<void>;
}
