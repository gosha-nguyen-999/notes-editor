/**
 * Throwaway Stage-0 prototype for Google Sign-In (OAuth 2.0 + PKCE) and Google Drive REST API v3.
 * Pure TypeScript using only standard Web APIs — zero external dependencies.
 */

export const DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
  scope?: string;
}

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  md5Checksum?: string;
  version?: string;
  modifiedTime?: string;
  trashed?: boolean;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FILE_FIELDS =
  "id,name,mimeType,parents,md5Checksum,version,modifiedTime,trashed";
const FOLDER_MIME = "application/vnd.google-apps.folder";

const PKCE_CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const textEncoder = new TextEncoder();

/** Standard RFC 4648 base64url encoding without `=` padding. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let base64 = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;

    base64 += BASE64_ALPHABET[b0 >> 2];
    base64 += BASE64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < len) {
      base64 += BASE64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    }
    if (i + 2 < len) {
      base64 += BASE64_ALPHABET[b2 & 63];
    }
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_");
}

/** Cryptographically random RFC 7636 PKCE verifier (length clamped to 43..128). */
export function generateCodeVerifier(length = 64): string {
  const clamped = Math.max(43, Math.min(128, Math.floor(length)));
  const random = new Uint8Array(clamped);
  globalThis.crypto.getRandomValues(random);
  let out = "";
  for (let i = 0; i < clamped; i++) {
    out += PKCE_CHARSET[random[i] % PKCE_CHARSET.length];
  }
  return out;
}

/** RFC 7636 S256 code challenge: `base64url(SHA-256(utf8(verifier)))`. */
export async function deriveCodeChallenge(verifier: string): Promise<string> {
  const data = textEncoder.encode(verifier);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(hashBuffer));
}

/** Builds a Google OAuth 2.0 authorization URL with PKCE S256 and offline access. */
export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    (params.scopes ?? DRIVE_SCOPES).join(" "),
  );
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  return url.toString();
}

/** Builds an RFC 2387 `multipart/related` body containing JSON metadata + raw binary bytes. */
export function buildMultipartRelatedBody(
  metadata: Record<string, unknown>,
  content: Uint8Array,
  contentType: string,
  boundary?: string,
): { body: Uint8Array; contentType: string } {
  const b = boundary ?? `notes-editor-${generateCodeVerifier(43).slice(0, 24)}`;
  const preamble = textEncoder.encode(
    `--${b}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${b}\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const epilogue = textEncoder.encode(`\r\n--${b}--\r\n`);

  const body = new Uint8Array(
    preamble.byteLength + content.byteLength + epilogue.byteLength,
  );
  body.set(preamble, 0);
  body.set(content, preamble.byteLength);
  body.set(epilogue, preamble.byteLength + content.byteLength);

  return {
    body,
    contentType: `multipart/related; boundary=${b}`,
  };
}

/** Groups non-trashed files by exact `name` and returns only names appearing more than once. */
export function findDuplicateNames(
  files: readonly DriveFileMeta[],
): Map<string, DriveFileMeta[]> {
  const grouped = new Map<string, DriveFileMeta[]>();
  for (const file of files) {
    if (file.trashed) continue;
    const list = grouped.get(file.name);
    if (list) {
      list.push(file);
    } else {
      grouped.set(file.name, [file]);
    }
  }
  const duplicates = new Map<string, DriveFileMeta[]>();
  for (const [name, list] of grouped.entries()) {
    if (list.length > 1) {
      duplicates.set(name, list);
    }
  }
  return duplicates;
}

export class DriveConflictError extends Error {
  readonly fileId: string;
  readonly expectedVersion: string;
  readonly actualVersion: string;

  constructor(
    fileId: string,
    expectedVersion: string,
    actualVersion: string,
  ) {
    super(
      `Drive version conflict for ${fileId}: expected version ${expectedVersion}, found ${actualVersion}`,
    );
    this.name = "DriveConflictError";
    this.fileId = fileId;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export class DriveProtoClient {
  private readonly accessToken: string;
  private readonly fetchImpl: FetchLike;

  constructor(accessToken: string, fetchImpl?: FetchLike) {
    this.accessToken = accessToken;
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      ...extra,
    };
  }

  private async expectJson<T>(res: Response, action: string): Promise<T> {
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Drive API ${action} failed (${res.status}): ${detail.slice(0, 300)}`,
      );
    }
    return (await res.json()) as T;
  }

  async listFiles(
    query: {
      spaces?: "drive" | "appDataFolder";
      q?: string;
    } = {},
  ): Promise<DriveFileMeta[]> {
    const out: DriveFileMeta[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        pageSize: "100",
      });
      if (query.spaces) params.set("spaces", query.spaces);
      if (query.q) params.set("q", query.q);
      if (pageToken) params.set("pageToken", pageToken);

      const res = await this.fetchImpl(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        {
          method: "GET",
          headers: this.authHeaders(),
        },
      );
      const data = await this.expectJson<{
        files?: DriveFileMeta[];
        nextPageToken?: string;
      }>(res, "listFiles");
      if (Array.isArray(data.files)) {
        out.push(...data.files);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return out;
  }

  async createFolder(name: string, parentId?: string): Promise<DriveFileMeta> {
    const metadata: Record<string, unknown> = {
      name,
      mimeType: FOLDER_MIME,
    };
    if (parentId) {
      metadata.parents = [parentId];
    }

    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: this.authHeaders({
          "Content-Type": "application/json; charset=UTF-8",
        }),
        body: JSON.stringify(metadata),
      },
    );
    return this.expectJson<DriveFileMeta>(res, "createFolder");
  }

  async uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
    appData?: boolean;
  }): Promise<DriveFileMeta> {
    const metadata: Record<string, unknown> = {
      name: opts.name,
      mimeType: opts.mimeType,
    };
    if (opts.appData) {
      metadata.parents = ["appDataFolder"];
    } else if (opts.parentId) {
      metadata.parents = [opts.parentId];
    }

    const { body, contentType } = buildMultipartRelatedBody(
      metadata,
      opts.content,
      opts.mimeType,
    );

    const res = await this.fetchImpl(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: this.authHeaders({ "Content-Type": contentType }),
        body: new Uint8Array(body),
      },
    );
    return this.expectJson<DriveFileMeta>(res, "uploadFile");
  }

  async downloadBytes(fileId: string): Promise<Uint8Array> {
    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        method: "GET",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Drive API downloadBytes failed (${res.status}): ${detail.slice(0, 300)}`,
      );
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Updates file content only if remote `version` still matches `expectedVersion` (throws DriveConflictError if changed). */
  async updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta> {
    const metaRes = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(opts.fileId)}?fields=id,name,mimeType,version,md5Checksum`,
      {
        method: "GET",
        headers: this.authHeaders(),
      },
    );
    const current = await this.expectJson<DriveFileMeta>(
      metaRes,
      "updateFileChecked(meta)",
    );
    const actualVersion = String(current.version ?? "");
    if (actualVersion !== opts.expectedVersion) {
      throw new DriveConflictError(
        opts.fileId,
        opts.expectedVersion,
        actualVersion,
      );
    }

    const patchRes = await this.fetchImpl(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(opts.fileId)}?uploadType=media&fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "PATCH",
        headers: this.authHeaders({ "Content-Type": opts.mimeType }),
        body: new Uint8Array(opts.content),
      },
    );
    return this.expectJson<DriveFileMeta>(patchRes, "updateFileChecked(patch)");
  }

  async moveFile(
    fileId: string,
    addParentId: string,
    removeParentId: string,
  ): Promise<DriveFileMeta> {
    const params = new URLSearchParams({
      addParents: addParentId,
      removeParents: removeParentId,
      fields: FILE_FIELDS,
    });
    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: "PATCH",
        headers: this.authHeaders({
          "Content-Type": "application/json; charset=UTF-8",
        }),
        body: "{}",
      },
    );
    return this.expectJson<DriveFileMeta>(res, "moveFile");
  }

  async trashFile(fileId: string): Promise<void> {
    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`,
      {
        method: "PATCH",
        headers: this.authHeaders({
          "Content-Type": "application/json; charset=UTF-8",
        }),
        body: JSON.stringify({ trashed: true }),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Drive API trashFile failed (${res.status}): ${detail.slice(0, 300)}`,
      );
    }
  }
}
