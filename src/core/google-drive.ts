/**
 * Production Google Drive REST API v3 client (`drive.appdata` + `drive.file`).
 * Pure TypeScript using only standard Web APIs — zero external dependencies.
 */

import { generateCodeVerifier, type FetchLike } from "./google-auth";

export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  md5Checksum?: string;
  version?: string;
  modifiedTime?: string;
  size?: string;
  trashed?: boolean;
}

export interface DriveRevisionMeta {
  id: string;
  modifiedTime: string;
  size?: string;
  lastModifyingUser?: { displayName?: string; emailAddress?: string };
}

export interface WorkspaceTreeListing {
  /** Map of normalized repo-relative path (e.g. "Work/Plan.md", "Work/.assets/a.png") to DriveFileMeta. */
  files: Map<string, DriveFileMeta>;
  /** Map of normalized folder path (e.g. "Work", "Work/.assets") to Drive folder ID. */
  folders: Map<string, string>;
  /** Any paths where Drive contained multiple non-trashed items with the same name in the same parent. */
  duplicates: Map<string, DriveFileMeta[]>;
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

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FILE_FIELDS =
  "id,name,mimeType,parents,md5Checksum,version,modifiedTime,size,trashed";
const REVISION_FIELDS =
  "id,modifiedTime,size,lastModifyingUser(displayName,emailAddress)";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function buildMultipartRelated(
  metadata: Record<string, unknown>,
  content: Uint8Array,
  contentType: string,
): { body: Uint8Array; contentType: string } {
  const boundary = `notes-editor-${generateCodeVerifier(43).slice(0, 24)}`;
  const preamble = textEncoder.encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const epilogue = textEncoder.encode(`\r\n--${boundary}--\r\n`);

  const body = new Uint8Array(
    preamble.byteLength + content.byteLength + epilogue.byteLength,
  );
  body.set(preamble, 0);
  body.set(content, preamble.byteLength);
  body.set(epilogue, preamble.byteLength + content.byteLength);

  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

function pickCanonicalSibling(siblings: readonly DriveFileMeta[]): DriveFileMeta {
  let best = siblings[0];
  for (let i = 1; i < siblings.length; i++) {
    const cur = siblings[i];
    const curMod = cur.modifiedTime ?? "";
    const bestMod = best.modifiedTime ?? "";
    if (curMod > bestMod || (curMod === bestMod && cur.id < best.id)) {
      best = cur;
    }
  }
  return best;
}

export class GoogleDriveClient {
  private readonly accessToken: string;
  private readonly fetchImpl: FetchLike;

  constructor(accessToken: string, fetchImpl?: FetchLike) {
    this.accessToken = accessToken;
    this.fetchImpl =
      fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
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
        `Google Drive ${action} failed (HTTP ${res.status}): ${detail.slice(0, 200)}`,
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
      mimeType: DRIVE_FOLDER_MIME,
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

  async ensureFolderPath(
    rootFolderId: string,
    folderPath: string,
    knownFolders?: Map<string, string>,
  ): Promise<string> {
    const segments = folderPath.split("/").filter((s) => s.length > 0);
    if (segments.length === 0) return rootFolderId;

    let parentId = rootFolderId;
    let currentPath = "";

    for (const segment of segments) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const cached = knownFolders?.get(currentPath);
      if (cached) {
        parentId = cached;
        continue;
      }

      const existing = await this.listFiles({
        spaces: "drive",
        q: `'${escapeDriveQueryValue(parentId)}' in parents and name = '${escapeDriveQueryValue(segment)}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`,
      });
      const nonTrashed = existing.filter(
        (f) => !f.trashed && f.name === segment && f.mimeType === DRIVE_FOLDER_MIME,
      );

      let folderId: string;
      if (nonTrashed.length > 0) {
        folderId = pickCanonicalSibling(nonTrashed).id;
      } else {
        const created = await this.createFolder(segment, parentId);
        folderId = created.id;
      }

      knownFolders?.set(currentPath, folderId);
      parentId = folderId;
    }

    return parentId;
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

    const { body, contentType } = buildMultipartRelated(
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
        `Google Drive downloadBytes failed (HTTP ${res.status}): ${detail.slice(0, 200)}`,
      );
    }
    return new Uint8Array(await res.arrayBuffer());
  }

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

  async moveOrRenameFile(opts: {
    fileId: string;
    newName?: string;
    addParentId?: string;
    removeParentId?: string;
  }): Promise<DriveFileMeta> {
    const params = new URLSearchParams({ fields: FILE_FIELDS });
    if (opts.addParentId) params.set("addParents", opts.addParentId);
    if (opts.removeParentId) params.set("removeParents", opts.removeParentId);

    const metadata: Record<string, unknown> = {};
    if (opts.newName !== undefined) {
      metadata.name = opts.newName;
    }

    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(opts.fileId)}?${params.toString()}`,
      {
        method: "PATCH",
        headers: this.authHeaders({
          "Content-Type": "application/json; charset=UTF-8",
        }),
        body: JSON.stringify(metadata),
      },
    );
    return this.expectJson<DriveFileMeta>(res, "moveOrRenameFile");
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
        `Google Drive trashFile failed (HTTP ${res.status}): ${detail.slice(0, 200)}`,
      );
    }
  }

  async readAppDataJson<T>(
    name: string,
  ): Promise<{ id: string; data: T } | null> {
    const files = await this.listFiles({
      spaces: "appDataFolder",
      q: `name = '${escapeDriveQueryValue(name)}' and trashed = false`,
    });
    const matches = files.filter((f) => !f.trashed && f.name === name);
    if (matches.length === 0) return null;

    const target = pickCanonicalSibling(matches);
    const bytes = await this.downloadBytes(target.id);
    const data = JSON.parse(textDecoder.decode(bytes)) as T;
    return { id: target.id, data };
  }

  async writeAppDataJson(name: string, data: unknown): Promise<DriveFileMeta> {
    const content = textEncoder.encode(JSON.stringify(data, null, 2) + "\n");
    const files = await this.listFiles({
      spaces: "appDataFolder",
      q: `name = '${escapeDriveQueryValue(name)}' and trashed = false`,
    });
    const matches = files.filter((f) => !f.trashed && f.name === name);

    if (matches.length > 0) {
      const target = pickCanonicalSibling(matches);
      const res = await this.fetchImpl(
        `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(target.id)}?uploadType=media&fields=${encodeURIComponent(FILE_FIELDS)}`,
        {
          method: "PATCH",
          headers: this.authHeaders({ "Content-Type": "application/json" }),
          body: new Uint8Array(content),
        },
      );
      return this.expectJson<DriveFileMeta>(res, "writeAppDataJson(patch)");
    }

    return this.uploadFile({
      name,
      mimeType: "application/json",
      content,
      appData: true,
    });
  }

  async listWorkspaceTree(rootFolderId: string): Promise<WorkspaceTreeListing> {
    const files = new Map<string, DriveFileMeta>();
    const folders = new Map<string, string>();
    const duplicates = new Map<string, DriveFileMeta[]>();

    const walk = async (folderId: string, prefix: string): Promise<void> => {
      const children = await this.listFiles({
        spaces: "drive",
        q: `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`,
      });

      const byName = new Map<string, DriveFileMeta[]>();
      for (const item of children) {
        if (item.trashed) continue;
        const list = byName.get(item.name);
        if (list) {
          list.push(item);
        } else {
          byName.set(item.name, [item]);
        }
      }

      for (const [name, siblings] of byName.entries()) {
        const relPath = prefix ? `${prefix}/${name}` : name;
        if (siblings.length > 1) {
          duplicates.set(relPath, siblings);
        }
        const canonical = pickCanonicalSibling(siblings);
        if (canonical.mimeType === DRIVE_FOLDER_MIME) {
          folders.set(relPath, canonical.id);
          await walk(canonical.id, relPath);
        } else {
          files.set(relPath, canonical);
        }
      }
    };

    await walk(rootFolderId, "");
    return { files, folders, duplicates };
  }

  async listFileRevisions(fileId: string): Promise<DriveRevisionMeta[]> {
    const out: DriveRevisionMeta[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        fields: `nextPageToken,revisions(${REVISION_FIELDS})`,
        pageSize: "100",
      });
      if (pageToken) params.set("pageToken", pageToken);

      const res = await this.fetchImpl(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/revisions?${params.toString()}`,
        {
          method: "GET",
          headers: this.authHeaders(),
        },
      );
      const data = await this.expectJson<{
        revisions?: DriveRevisionMeta[];
        nextPageToken?: string;
      }>(res, "listFileRevisions");
      if (Array.isArray(data.revisions)) {
        out.push(...data.revisions);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return out;
  }

  async downloadRevisionText(
    fileId: string,
    revisionId: string,
  ): Promise<string> {
    const res = await this.fetchImpl(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}?alt=media`,
      {
        method: "GET",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Google Drive downloadRevisionText failed (HTTP ${res.status}): ${detail.slice(0, 200)}`,
      );
    }
    return res.text();
  }
}
