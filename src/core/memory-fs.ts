import type { DirEntry, EntryKind, FileSystem } from "./fs";

/** In-memory, case-sensitive FileSystem for tests. */
export class MemoryFileSystem implements FileSystem {
  private readonly files = new Map<string, string>();
  private readonly dirs = new Set<string>([""]);

  /** Keys are file paths with their text. A key ending in "/" is an empty folder. */
  constructor(files?: Record<string, string>) {
    if (!files) return;

    for (const [key, value] of Object.entries(files)) {
      if (key.endsWith("/")) {
        const dirPath = key.slice(0, -1);
        if (dirPath.length > 0) {
          this.ensureDir(dirPath);
        }
      } else {
        this.ensureParents(key);
        this.files.set(key, value);
      }
    }
  }

  /** Every file with its text, plus every empty folder as "path/": "". Same format as the constructor. */
  snapshot(): Record<string, string> {
    const result: Record<string, string> = {};

    for (const [path, text] of this.files.entries()) {
      result[path] = text;
    }

    for (const dir of this.dirs) {
      if (dir !== "" && this.isEmptyDir(dir)) {
        result[`${dir}/`] = "";
      }
    }

    return result;
  }

  async list(dir: string): Promise<DirEntry[]> {
    if (!this.dirs.has(dir)) {
      return [];
    }

    const prefix = dir === "" ? "" : `${dir}/`;
    const entries: DirEntry[] = [];

    for (const filePath of this.files.keys()) {
      if (!filePath.startsWith(prefix)) continue;
      const rest = filePath.slice(prefix.length);
      if (rest.length > 0 && !rest.includes("/")) {
        entries.push({ name: rest, kind: "file" });
      }
    }

    for (const dirPath of this.dirs) {
      if (dirPath === "" || !dirPath.startsWith(prefix)) continue;
      const rest = dirPath.slice(prefix.length);
      if (rest.length > 0 && !rest.includes("/")) {
        entries.push({ name: rest, kind: "dir" });
      }
    }

    return entries;
  }

  async exists(path: string): Promise<EntryKind | null> {
    if (path === "") return "dir";
    if (this.files.has(path)) return "file";
    if (this.dirs.has(path)) return "dir";
    return null;
  }

  async readText(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) {
      throw new Error(`File not found: ${path}`);
    }
    return text;
  }

  async writeText(path: string, text: string): Promise<void> {
    if (path === "" || this.dirs.has(path)) {
      throw new Error(`Cannot write file over directory: ${path}`);
    }
    this.ensureParents(path);
    this.files.set(path, text);
  }

  async rename(from: string, to: string): Promise<void> {
    if (from === "") {
      throw new Error("Cannot rename root directory");
    }

    const fromKind = await this.exists(from);
    if (fromKind === null) {
      throw new Error(`Source not found: ${from}`);
    }

    const toKind = await this.exists(to);
    if (toKind !== null) {
      throw new Error(`Target already exists: ${to}`);
    }

    if (fromKind === "file") {
      const content = this.files.get(from)!;
      this.files.delete(from);
      this.ensureParents(to);
      this.files.set(to, content);
      return;
    }

    // Moving a directory
    if (to === from || to.startsWith(`${from}/`)) {
      throw new Error(`Cannot move directory "${from}" into "${to}"`);
    }

    const prefix = `${from}/`;

    const filesToMove: Array<[string, string]> = [];
    for (const [filePath, text] of this.files.entries()) {
      if (filePath.startsWith(prefix)) {
        filesToMove.push([filePath, text]);
      }
    }

    const dirsToMove: string[] = [];
    for (const dirPath of this.dirs) {
      if (dirPath === from || dirPath.startsWith(prefix)) {
        dirsToMove.push(dirPath);
      }
    }

    for (const [filePath] of filesToMove) {
      this.files.delete(filePath);
    }
    for (const dirPath of dirsToMove) {
      this.dirs.delete(dirPath);
    }

    this.ensureParents(to);
    for (const dirPath of dirsToMove) {
      const nextDir = dirPath === from ? to : `${to}/${dirPath.slice(prefix.length)}`;
      this.dirs.add(nextDir);
    }
    for (const [filePath, text] of filesToMove) {
      const nextFile = `${to}/${filePath.slice(prefix.length)}`;
      this.files.set(nextFile, text);
    }
  }

  async remove(path: string): Promise<void> {
    if (path === "") {
      throw new Error("Cannot remove root directory");
    }

    if (this.files.has(path)) {
      this.files.delete(path);
      return;
    }

    if (this.dirs.has(path)) {
      if (!this.isEmptyDir(path)) {
        throw new Error(`Directory not empty: ${path}`);
      }
      this.dirs.delete(path);
      return;
    }

    throw new Error(`Path not found: ${path}`);
  }

  private ensureParents(path: string): void {
    const parts = path.split("/");
    let current = "";
    for (let i = 0; i < parts.length - 1; i++) {
      current = current === "" ? parts[i] : `${current}/${parts[i]}`;
      if (this.files.has(current)) {
        throw new Error(`Parent path is a file: ${current}`);
      }
      this.dirs.add(current);
    }
  }

  private ensureDir(dirPath: string): void {
    const parts = dirPath.split("/");
    let current = "";
    for (const part of parts) {
      current = current === "" ? part : `${current}/${part}`;
      if (this.files.has(current)) {
        throw new Error(`Path is a file: ${current}`);
      }
      this.dirs.add(current);
    }
  }

  private isEmptyDir(dir: string): boolean {
    const prefix = `${dir}/`;
    for (const filePath of this.files.keys()) {
      if (filePath.startsWith(prefix)) return false;
    }
    for (const dirPath of this.dirs) {
      if (dirPath.startsWith(prefix)) return false;
    }
    return true;
  }
}
