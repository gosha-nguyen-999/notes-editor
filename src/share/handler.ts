import { MAX_PUBLIC_SHARE_BYTES } from "../core/public-shares";
import { isValidShareId } from "../core/web-links";

const SHARE_KEY_PREFIX = "share:";
const MAX_TITLE_CHARS = 200;
const MAX_ICON_CHARS = 64;

const textEncoder = new TextEncoder();

export interface ShareKvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** In-memory ShareKvStore for unit tests (mirrors Cloudflare KV semantics). */
export class MemoryShareKvStore implements ShareKvStore {
  private readonly map = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }

  async put(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
}

interface StoredShareRecord {
  id: string;
  title: string;
  icon: string | null;
  markdown: string;
  updatedAt: string;
  editTokenHash: string;
}

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function base64UrlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;

    out += BASE64URL_ALPHABET[b0 >> 2];
    out += BASE64URL_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) {
      out += BASE64URL_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    }
    if (i + 2 < bytes.length) {
      out += BASE64URL_ALPHABET[b2 & 63];
    }
  }
  return out;
}

function randomBase64Url(numBytes: number): string {
  const bytes = new Uint8Array(numBytes);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(value),
  );
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const len = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < len; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function parseBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function extractShareId(pathname: string): {
  isCollection: boolean;
  id: string | null;
} {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/api/share") {
    return { isCollection: true, id: null };
  }
  const prefix = "/api/share/";
  if (!clean.startsWith(prefix)) {
    return { isCollection: false, id: null };
  }
  const id = clean.slice(prefix.length);
  return { isCollection: false, id };
}

type ValidatedPayload =
  | { ok: true; title: string; icon: string | null; markdown: string }
  | { ok: false; status: number; error: string };

async function validatePayload(request: Request): Promise<ValidatedPayload> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, error: "Request body must be valid JSON." };
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      status: 400,
      error: "Request body must be a JSON object.",
    };
  }

  const obj = raw as Record<string, unknown>;
  if (typeof obj.title !== "string") {
    return { ok: false, status: 400, error: "Title must be a string." };
  }
  const title = obj.title.trim();
  if (title.length === 0 || title.length > MAX_TITLE_CHARS) {
    return {
      ok: false,
      status: 400,
      error: `Title must be between 1 and ${MAX_TITLE_CHARS} characters.`,
    };
  }

  if (typeof obj.markdown !== "string") {
    return { ok: false, status: 400, error: "Markdown content must be a string." };
  }
  const mdBytes = textEncoder.encode(obj.markdown).byteLength;
  if (mdBytes > MAX_PUBLIC_SHARE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "Note is too large to share publicly (maximum 512 KB).",
    };
  }

  let icon: string | null = null;
  if (obj.icon !== undefined && obj.icon !== null) {
    if (typeof obj.icon !== "string") {
      return { ok: false, status: 400, error: "Icon must be a string or null." };
    }
    const cleanIcon = obj.icon.trim();
    if (cleanIcon.length > MAX_ICON_CHARS) {
      return {
        ok: false,
        status: 400,
        error: `Icon must be at most ${MAX_ICON_CHARS} characters.`,
      };
    }
    icon = cleanIcon.length > 0 ? cleanIcon : null;
  }

  return { ok: true, title, icon, markdown: obj.markdown };
}

function parseStoredRecord(raw: string | null): StoredShareRecord | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as Partial<StoredShareRecord> | null;
    if (
      !obj ||
      typeof obj.id !== "string" ||
      typeof obj.title !== "string" ||
      typeof obj.markdown !== "string" ||
      typeof obj.updatedAt !== "string" ||
      typeof obj.editTokenHash !== "string"
    ) {
      return null;
    }
    return {
      id: obj.id,
      title: obj.title,
      icon: typeof obj.icon === "string" && obj.icon.trim() ? obj.icon : null,
      markdown: obj.markdown,
      updatedAt: obj.updatedAt,
      editTokenHash: obj.editTokenHash,
    };
  } catch {
    return null;
  }
}

export async function handleShareRequest(
  request: Request,
  kv: ShareKvStore | null,
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  if (kv === null) {
    return jsonResponse(
      {
        error:
          "Public sharing is not configured on this server (missing PUBLIC_SHARES KV binding).",
      },
      503,
    );
  }

  const url = new URL(request.url);
  const { isCollection, id } = extractShareId(url.pathname);

  if (method === "POST") {
    if (!isCollection) {
      return jsonResponse({ error: "POST must target /api/share." }, 400);
    }
    const payload = await validatePayload(request);
    if (!payload.ok) {
      return jsonResponse({ error: payload.error }, payload.status);
    }

    const shareId = randomBase64Url(12); // 16 URL-safe chars
    const editToken = randomBase64Url(32); // 43 URL-safe chars
    const editTokenHash = await sha256Hex(editToken);
    const updatedAt = new Date().toISOString();

    const record: StoredShareRecord = {
      id: shareId,
      title: payload.title,
      icon: payload.icon,
      markdown: payload.markdown,
      updatedAt,
      editTokenHash,
    };
    await kv.put(`${SHARE_KEY_PREFIX}${shareId}`, JSON.stringify(record));

    return jsonResponse({ id: shareId, editToken, updatedAt }, 201, {
      "Cache-Control": "no-store",
    });
  }

  if (method === "GET") {
    if (!id || !isValidShareId(id)) {
      return jsonResponse({ error: "Invalid share ID." }, 400);
    }
    const stored = parseStoredRecord(await kv.get(`${SHARE_KEY_PREFIX}${id}`));
    if (!stored) {
      return jsonResponse({ error: "Public link not found." }, 404);
    }
    return jsonResponse(
      {
        id: stored.id,
        title: stored.title,
        icon: stored.icon,
        markdown: stored.markdown,
        updatedAt: stored.updatedAt,
      },
      200,
      { "Cache-Control": "no-store" },
    );
  }

  if (method === "PUT") {
    if (!id || !isValidShareId(id)) {
      return jsonResponse({ error: "Invalid share ID." }, 400);
    }
    const token = parseBearerToken(request);
    if (!token) {
      return jsonResponse({ error: "Missing authorization token." }, 401);
    }
    const stored = parseStoredRecord(await kv.get(`${SHARE_KEY_PREFIX}${id}`));
    if (!stored) {
      return jsonResponse({ error: "Public link not found." }, 404);
    }
    const providedHash = await sha256Hex(token);
    if (!constantTimeEqual(providedHash, stored.editTokenHash)) {
      return jsonResponse({ error: "Invalid authorization token." }, 403);
    }

    const payload = await validatePayload(request);
    if (!payload.ok) {
      return jsonResponse({ error: payload.error }, payload.status);
    }

    const updatedAt = new Date().toISOString();
    const nextRecord: StoredShareRecord = {
      id: stored.id,
      title: payload.title,
      icon: payload.icon,
      markdown: payload.markdown,
      updatedAt,
      editTokenHash: stored.editTokenHash,
    };
    await kv.put(`${SHARE_KEY_PREFIX}${id}`, JSON.stringify(nextRecord));

    return jsonResponse({ id: stored.id, updatedAt }, 200, {
      "Cache-Control": "no-store",
    });
  }

  if (method === "DELETE") {
    if (!id || !isValidShareId(id)) {
      return jsonResponse({ error: "Invalid share ID." }, 400);
    }
    const token = parseBearerToken(request);
    if (!token) {
      return jsonResponse({ error: "Missing authorization token." }, 401);
    }
    const stored = parseStoredRecord(await kv.get(`${SHARE_KEY_PREFIX}${id}`));
    if (!stored) {
      return jsonResponse({ error: "Public link not found." }, 404);
    }
    const providedHash = await sha256Hex(token);
    if (!constantTimeEqual(providedHash, stored.editTokenHash)) {
      return jsonResponse({ error: "Invalid authorization token." }, 403);
    }

    await kv.delete(`${SHARE_KEY_PREFIX}${id}`);
    return jsonResponse({ deleted: true }, 200, {
      "Cache-Control": "no-store",
    });
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}
