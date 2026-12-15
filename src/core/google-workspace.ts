import type { DriveFileMeta } from "./google-drive";

export const GOOGLE_WORKSPACE_APPDATA_FILE = "workspace.json";
export const DEFAULT_DRIVE_FOLDER_NAME = "Notes Editor";

export interface GoogleWorkspaceMeta {
  version: 1;
  rootFolderId: string;
  rootFolderName: string;
}

export interface WorkspaceDiscoveryClient {
  readAppDataJson<T>(name: string): Promise<{ id: string; data: T } | null>;
  writeAppDataJson(name: string, data: unknown): Promise<DriveFileMeta>;
  createFolder(name: string, parentId?: string): Promise<DriveFileMeta>;
}

export type OAuthCallbackResult =
  | { ok: true; code: string }
  | { ok: false; message: string };

const textDecoder = new TextDecoder("utf-8");

export function parseGoogleWorkspace(raw: unknown): GoogleWorkspaceMeta | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return null;

  if (typeof obj.rootFolderId !== "string") return null;
  const rootFolderId = obj.rootFolderId.trim();
  if (rootFolderId.length === 0 || /\s/.test(rootFolderId)) return null;

  if (typeof obj.rootFolderName !== "string") return null;
  const rootFolderName = obj.rootFolderName.trim();
  if (rootFolderName.length === 0) return null;

  return {
    version: 1,
    rootFolderId,
    rootFolderName,
  };
}

export async function discoverOrCreateWorkspace(
  client: WorkspaceDiscoveryClient,
  folderName?: string,
): Promise<{
  rootFolderId: string;
  rootFolderName: string;
  isExisting: boolean;
}> {
  const existing = await client.readAppDataJson<unknown>(
    GOOGLE_WORKSPACE_APPDATA_FILE,
  );
  const parsed = existing ? parseGoogleWorkspace(existing.data) : null;
  if (parsed) {
    return {
      rootFolderId: parsed.rootFolderId,
      rootFolderName: parsed.rootFolderName,
      isExisting: true,
    };
  }

  const targetName =
    folderName && folderName.trim().length > 0
      ? folderName.trim()
      : DEFAULT_DRIVE_FOLDER_NAME;
  const folder = await client.createFolder(targetName);
  const meta: GoogleWorkspaceMeta = {
    version: 1,
    rootFolderId: folder.id,
    rootFolderName: folder.name,
  };
  await client.writeAppDataJson(GOOGLE_WORKSPACE_APPDATA_FILE, meta);

  return {
    rootFolderId: meta.rootFolderId,
    rootFolderName: meta.rootFolderName,
    isExisting: false,
  };
}

export function parseGoogleOAuthCallback(
  callbackUrl: string,
  expectedState: string,
): OAuthCallbackResult {
  let url: URL;
  try {
    url = new URL(callbackUrl);
  } catch {
    return { ok: false, message: "Google sign-in failed." };
  }

  const params = url.searchParams;
  const error = params.get("error");
  if (error === "access_denied") {
    return { ok: false, message: "Google sign-in was canceled." };
  }
  if (error) {
    return { ok: false, message: "Google sign-in failed." };
  }

  const state = params.get("state") ?? "";
  if (!expectedState || state !== expectedState) {
    return { ok: false, message: "Sign-in state mismatch. Please try again." };
  }

  const code = (params.get("code") ?? "").trim();
  if (!code) {
    return {
      ok: false,
      message: "Google did not return an authorization code.",
    };
  }

  return { ok: true, code };
}

function decodeBase64UrlUtf8(segment: string): string | null {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(padLen);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return textDecoder.decode(bytes);
}

export function decodeIdTokenEmail(idToken: string | undefined): string | null {
  if (!idToken || typeof idToken !== "string") {
    return null;
  }
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    const payloadText = decodeBase64UrlUtf8(parts[1]);
    if (payloadText === null) return null;
    const payload = JSON.parse(payloadText) as unknown;
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      return null;
    }
    const rawEmail = (payload as Record<string, unknown>).email;
    if (typeof rawEmail !== "string") return null;
    const email = rawEmail.trim();
    if (!email || !email.includes("@") || /\s/.test(email)) {
      return null;
    }
    return email;
  } catch {
    return null;
  }
}
