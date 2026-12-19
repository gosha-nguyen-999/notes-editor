import type { DirEntry, EntryKind, FileSystem } from "../../src/core/fs";
import { GOOGLE_DRIVE_SCOPES } from "../../src/core/google-auth";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const ACCOUNT_KEY_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export interface KvEntry {
  kind: "file" | "dir";
  bytes?: Uint8Array;
}

export interface KvStore {
  get(key: string): Promise<KvEntry | null>;
  set(key: string, entry: KvEntry): Promise<void>;
  delete(key: string): Promise<void>;
  entries(): Promise<[string, KvEntry][]>;
  clear(): Promise<void>;
}

function cloneEntry(entry: KvEntry): KvEntry {
  return entry.kind === "file"
    ? { kind: "file", bytes: new Uint8Array(entry.bytes ?? new Uint8Array()) }
    : { kind: "dir" };
}

/** In-memory KvStore for unit tests (mirrors BrowserIdbKvStore semantics). */
export class MemoryKvStore implements KvStore {
  private readonly map = new Map<string, KvEntry>();

  async get(key: string): Promise<KvEntry | null> {
    const entry = this.map.get(key);
    return entry ? cloneEntry(entry) : null;
  }

  async set(key: string, entry: KvEntry): Promise<void> {
    this.map.set(key, cloneEntry(entry));
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }

  async entries(): Promise<[string, KvEntry][]> {
    const out: [string, KvEntry][] = [];
    for (const [k, v] of this.map.entries()) {
      out.push([k, cloneEntry(v)]);
    }
    return out;
  }

  async clear(): Promise<void> {
    this.map.clear();
  }
}

/** Browser IndexedDB-backed KvStore (zero dependencies, uses native `indexedDB`). */
export class BrowserIdbKvStore implements KvStore {
  private readonly dbName: string;
  private readonly storeName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(
    dbName = "notes-editor-web-proto",
    storeName = "kv",
  ) {
    this.dbName = dbName;
    this.storeName = storeName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === "undefined") {
      return Promise.reject(
        new Error("IndexedDB is not available in this environment."),
      );
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error("Failed to open IndexedDB."));
      };
    });
    return this.dbPromise;
  }

  async get(key: string): Promise<KvEntry | null> {
    const db = await this.openDb();
    return new Promise<KvEntry | null>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readonly");
      const req = tx.objectStore(this.storeName).get(key);
      req.onsuccess = () => {
        const raw = req.result as KvEntry | undefined;
        resolve(raw ? cloneEntry(raw) : null);
      };
      req.onerror = () =>
        reject(req.error ?? new Error(`IndexedDB get failed for "${key}".`));
    });
  }

  async set(key: string, entry: KvEntry): Promise<void> {
    const db = await this.openDb();
    const copy = cloneEntry(entry);
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      tx.objectStore(this.storeName).put(copy, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error(`IndexedDB set failed for "${key}".`));
      tx.onabort = () =>
        reject(tx.error ?? new Error(`IndexedDB set aborted for "${key}".`));
    });
  }

  async delete(key: string): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      tx.objectStore(this.storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error(`IndexedDB delete failed for "${key}".`));
      tx.onabort = () =>
        reject(tx.error ?? new Error(`IndexedDB delete aborted for "${key}".`));
    });
  }

  async entries(): Promise<[string, KvEntry][]> {
    const db = await this.openDb();
    return new Promise<[string, KvEntry][]>((resolve, reject) => {
      const out: [string, KvEntry][] = [];
      const tx = db.transaction(this.storeName, "readonly");
      const req = tx.objectStore(this.storeName).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(out);
          return;
        }
        if (typeof cursor.key === "string" && cursor.value) {
          out.push([cursor.key, cloneEntry(cursor.value as KvEntry)]);
        }
        cursor.continue();
      };
      req.onerror = () =>
        reject(req.error ?? new Error("IndexedDB entries cursor failed."));
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      tx.objectStore(this.storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("IndexedDB clear failed."));
      tx.onabort = () =>
        reject(tx.error ?? new Error("IndexedDB clear aborted."));
    });
  }
}

/** Validates and normalizes a relative notes path; rejects leading/trailing `/`, `..`, `.`, `\`, and NUL/control chars. */
export function normalizeWebPath(path: string, allowEmpty = false): string {
  if (path === "") {
    if (allowEmpty) return "";
    throw new Error("Path cannot be empty.");
  }

  if (path.includes("\\") || CONTROL_CHAR_RE.test(path)) {
    throw new Error(`Invalid characters in path: "${path}"`);
  }

  if (path.startsWith("/") || path.endsWith("/")) {
    throw new Error(`Path must not start or end with '/': "${path}"`);
  }

  const segments = path.split("/");
  for (const seg of segments) {
    if (seg === "" || seg === "." || seg === "..") {
      throw new Error(`Invalid path segment in: "${path}"`);
    }
  }

  return path;
}

export class WebFileSystemProto implements FileSystem {
  private readonly kv: KvStore;

  constructor(kv: KvStore) {
    this.kv = kv;
  }

  private async ensureParents(path: string): Promise<void> {
    const parts = path.split("/");
    let current = "";
    for (let i = 0; i < parts.length - 1; i++) {
      current = current === "" ? parts[i] : `${current}/${parts[i]}`;
      const existing = await this.kv.get(current);
      if (existing?.kind === "file") {
        throw new Error(`Parent path is a file: ${current}`);
      }
      if (!existing) {
        await this.kv.set(current, { kind: "dir" });
      }
    }
  }

  async list(dir: string): Promise<DirEntry[]> {
    const norm = normalizeWebPath(dir, true);
    if (norm !== "") {
      const dirEntry = await this.kv.get(norm);
      if (!dirEntry || dirEntry.kind !== "dir") {
        return [];
      }
    }

    const prefix = norm === "" ? "" : `${norm}/`;
    const all = await this.kv.entries();
    const out: DirEntry[] = [];

    for (const [key, entry] of all) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (rest.length > 0 && !rest.includes("/")) {
        out.push({ name: rest, kind: entry.kind });
      }
    }

    return out;
  }

  async exists(path: string): Promise<EntryKind | null> {
    const norm = normalizeWebPath(path, true);
    if (norm === "") return "dir";
    const entry = await this.kv.get(norm);
    return entry ? entry.kind : null;
  }

  async readText(path: string): Promise<string> {
    const bytes = await this.readBytes(path);
    return textDecoder.decode(bytes);
  }

  async writeText(path: string, text: string): Promise<void> {
    await this.writeBytes(path, textEncoder.encode(text));
  }

  async readBytes(path: string): Promise<Uint8Array> {
    const norm = normalizeWebPath(path, false);
    const entry = await this.kv.get(norm);
    if (!entry || entry.kind !== "file") {
      throw new Error(`File not found: ${norm}`);
    }
    return new Uint8Array(entry.bytes ?? new Uint8Array());
  }

  async writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    const norm = normalizeWebPath(path, false);
    const existing = await this.kv.get(norm);
    if (existing?.kind === "dir") {
      throw new Error(`Cannot write file over directory: ${norm}`);
    }
    await this.ensureParents(norm);
    await this.kv.set(norm, { kind: "file", bytes: new Uint8Array(bytes) });
  }

  async rename(from: string, to: string): Promise<void> {
    const normFrom = normalizeWebPath(from, false);
    const normTo = normalizeWebPath(to, false);

    const fromEntry = await this.kv.get(normFrom);
    if (!fromEntry) {
      throw new Error(`Source not found: ${normFrom}`);
    }

    const toEntry = await this.kv.get(normTo);
    if (toEntry !== null) {
      throw new Error(`Target already exists: ${normTo}`);
    }

    if (fromEntry.kind === "file") {
      await this.ensureParents(normTo);
      await this.kv.set(normTo, {
        kind: "file",
        bytes: new Uint8Array(fromEntry.bytes ?? new Uint8Array()),
      });
      await this.kv.delete(normFrom);
      return;
    }

    // Moving a directory
    if (normTo === normFrom || normTo.startsWith(`${normFrom}/`)) {
      throw new Error(`Cannot move directory "${normFrom}" into "${normTo}"`);
    }

    const prefix = `${normFrom}/`;
    const all = await this.kv.entries();
    const toMove: [string, KvEntry][] = [];
    for (const [key, entry] of all) {
      if (key === normFrom || key.startsWith(prefix)) {
        toMove.push([key, entry]);
      }
    }

    for (const [key] of toMove) {
      await this.kv.delete(key);
    }

    await this.ensureParents(normTo);
    for (const [key, entry] of toMove) {
      const nextKey =
        key === normFrom ? normTo : `${normTo}/${key.slice(prefix.length)}`;
      await this.kv.set(nextKey, entry);
    }
  }

  async remove(path: string): Promise<void> {
    const norm = normalizeWebPath(path, false);
    const entry = await this.kv.get(norm);
    if (!entry) {
      throw new Error(`Path not found: ${norm}`);
    }

    if (entry.kind === "file") {
      await this.kv.delete(norm);
      return;
    }

    const prefix = `${norm}/`;
    const all = await this.kv.entries();
    for (const [key] of all) {
      if (key.startsWith(prefix)) {
        throw new Error(`Directory not empty: ${norm}`);
      }
    }

    await this.kv.delete(norm);
  }

  async listAll(): Promise<Record<string, DirEntry[]>> {
    const all = await this.kv.entries();
    const byDir = new Map<string, DirEntry[]>();
    byDir.set("", []);

    for (const [key, entry] of all) {
      const slash = key.lastIndexOf("/");
      const parent = slash === -1 ? "" : key.slice(0, slash);
      const name = slash === -1 ? key : key.slice(slash + 1);
      let bucket = byDir.get(parent);
      if (!bucket) {
        bucket = [];
        byDir.set(parent, bucket);
      }
      bucket.push({ name, kind: entry.kind });
    }

    const out: Record<string, DirEntry[]> = {};
    const stack: string[] = [""];

    while (stack.length > 0) {
      const dir = stack.pop()!;
      const entries = byDir.get(dir) ?? [];
      out[dir] = entries;
      for (const entry of entries) {
        if (entry.kind === "dir" && !entry.name.startsWith(".")) {
          stack.push(dir === "" ? entry.name : `${dir}/${entry.name}`);
        }
      }
    }

    return out;
  }

  async readManyText(paths: string[]): Promise<Record<string, string>> {
    const resolved: [string, string][] = paths.map((p) => [
      p,
      normalizeWebPath(p, false),
    ]);
    const out: Record<string, string> = {};
    for (const [orig, norm] of resolved) {
      const entry = await this.kv.get(norm);
      if (entry && entry.kind === "file") {
        out[orig] = textDecoder.decode(entry.bytes ?? new Uint8Array());
      }
    }
    return out;
  }

  async clearAll(): Promise<void> {
    await this.kv.clear();
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export class WebTokenStoreProto {
  private readonly storage: StorageLike;
  private readonly prefix: string;

  constructor(storage: StorageLike, prefix = "notes-editor:token:") {
    this.storage = storage;
    this.prefix = prefix;
  }

  private validateAccountKey(accountKey: string): string {
    if (!ACCOUNT_KEY_RE.test(accountKey)) {
      throw new Error(`Invalid account key: "${accountKey}"`);
    }
    return accountKey;
  }

  save(accountKey: string, token: string): void {
    const key = this.validateAccountKey(accountKey);
    this.storage.setItem(`${this.prefix}${key}`, token);
  }

  load(accountKey: string): string | null {
    const key = this.validateAccountKey(accountKey);
    return this.storage.getItem(`${this.prefix}${key}`);
  }

  clear(accountKey: string): void {
    const key = this.validateAccountKey(accountKey);
    this.storage.removeItem(`${this.prefix}${key}`);
  }

  clearAll(): void {
    const toRemove: string[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const k = this.storage.key(i);
      if (k !== null && k.startsWith(this.prefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      this.storage.removeItem(k);
    }
  }
}

export interface GisTokenRequestConfig {
  client_id: string;
  scope: string;
  prompt: "" | "consent" | "select_account";
}

export interface GisParsedToken {
  accessToken: string;
  expiresAtMs: number;
  scope: string;
  tokenType: string;
}

export function buildGisTokenRequest(params: {
  clientId: string;
  scopes?: readonly string[];
  prompt?: "" | "consent" | "select_account";
}): GisTokenRequestConfig {
  const clientId = params.clientId.trim();
  if (clientId.length === 0) {
    throw new Error("Google OAuth Web Client ID cannot be empty.");
  }
  const scopes = params.scopes ?? GOOGLE_DRIVE_SCOPES;
  const scope = scopes.map((s) => s.trim()).filter(Boolean).join(" ");
  if (scope.length === 0) {
    throw new Error("At least one Google OAuth scope is required.");
  }
  return {
    client_id: clientId,
    scope,
    prompt: params.prompt ?? "select_account",
  };
}

export function parseGisTokenResponse(
  raw: Record<string, unknown>,
  nowMs: number = Date.now(),
): GisParsedToken {
  if (typeof raw.error === "string" && raw.error.trim().length > 0) {
    const code = raw.error.trim();
    const desc =
      typeof raw.error_description === "string" &&
      raw.error_description.trim().length > 0
        ? `: ${raw.error_description.trim()}`
        : "";
    throw new Error(`Google sign-in failed (${code}${desc})`);
  }

  const accessToken =
    typeof raw.access_token === "string" ? raw.access_token.trim() : "";
  if (accessToken.length === 0) {
    throw new Error("Google sign-in response is missing access_token.");
  }

  const rawExpires =
    typeof raw.expires_in === "number"
      ? raw.expires_in
      : typeof raw.expires_in === "string"
        ? Number(raw.expires_in)
        : NaN;
  const expiresIn =
    Number.isFinite(rawExpires) && rawExpires > 0 ? rawExpires : 3600;

  const scope = typeof raw.scope === "string" ? raw.scope : "";
  const tokenType =
    typeof raw.token_type === "string" && raw.token_type.trim().length > 0
      ? raw.token_type.trim()
      : "Bearer";

  return {
    accessToken,
    expiresAtMs: nowMs + Math.round(expiresIn * 1000),
    scope,
    tokenType,
  };
}

export function isGisTokenExpired(
  expiresAtMs: number,
  nowMs: number = Date.now(),
  skewMs = 60_000,
): boolean {
  return nowMs + skewMs >= expiresAtMs;
}
