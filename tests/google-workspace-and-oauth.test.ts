import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRIVE_FOLDER_NAME,
  GOOGLE_WORKSPACE_APPDATA_FILE,
  decodeIdTokenEmail,
  discoverOrCreateWorkspace,
  parseGoogleOAuthCallback,
  parseGoogleWorkspace,
  type WorkspaceDiscoveryClient,
} from "../src/core/google-workspace";
import { DRIVE_FOLDER_MIME, type DriveFileMeta } from "../src/core/google-drive";
import { base64UrlEncode } from "../src/core/google-auth";

describe("parseGoogleWorkspace & discoverOrCreateWorkspace", () => {
  it("validates workspace metadata strictly", () => {
    expect(
      parseGoogleWorkspace({
        version: 1,
        rootFolderId: "folder-123",
        rootFolderName: "Notes Editor",
      }),
    ).toEqual({
      version: 1,
      rootFolderId: "folder-123",
      rootFolderName: "Notes Editor",
    });

    expect(parseGoogleWorkspace(null)).toBe(null);
    expect(
      parseGoogleWorkspace({ version: 2, rootFolderId: "f1", rootFolderName: "N" }),
    ).toBe(null);
    expect(
      parseGoogleWorkspace({ version: 1, rootFolderId: "bad id", rootFolderName: "N" }),
    ).toBe(null);
    expect(
      parseGoogleWorkspace({ version: 1, rootFolderId: "f1", rootFolderName: "" }),
    ).toBe(null);
  });

  it("creates a new Drive folder and writes workspace.json on first device, then reuses it on second device", async () => {
    let stored: unknown = null;
    let createCalls = 0;

    const client: WorkspaceDiscoveryClient = {
      async readAppDataJson<T>(name: string) {
        expect(name).toBe(GOOGLE_WORKSPACE_APPDATA_FILE);
        if (stored === null) return null;
        return { id: "app-ws-1", data: stored as T };
      },
      async writeAppDataJson(name: string, data: unknown): Promise<DriveFileMeta> {
        expect(name).toBe(GOOGLE_WORKSPACE_APPDATA_FILE);
        stored = data;
        return { id: "app-ws-1", name, mimeType: "application/json" };
      },
      async createFolder(name: string): Promise<DriveFileMeta> {
        createCalls += 1;
        return {
          id: `folder-${createCalls}`,
          name,
          mimeType: DRIVE_FOLDER_MIME,
        };
      },
    };

    // Device 1: creates folder and writes workspace.json
    const first = await discoverOrCreateWorkspace(client);
    expect(first).toEqual({
      rootFolderId: "folder-1",
      rootFolderName: DEFAULT_DRIVE_FOLDER_NAME,
      isExisting: false,
    });
    expect(createCalls).toBe(1);

    // Device 2: discovers existing workspace without creating a second folder
    const second = await discoverOrCreateWorkspace(client);
    expect(second).toEqual({
      rootFolderId: "folder-1",
      rootFolderName: DEFAULT_DRIVE_FOLDER_NAME,
      isExisting: true,
    });
    expect(createCalls).toBe(1);
  });
});

describe("parseGoogleOAuthCallback & decodeIdTokenEmail", () => {
  it("validates state, extracts authorization code, and handles cancel/errors cleanly", () => {
    expect(
      parseGoogleOAuthCallback(
        "http://127.0.0.1:54321/callback?code=auth-code-123&state=state-ok",
        "state-ok",
      ),
    ).toEqual({ ok: true, code: "auth-code-123" });

    expect(
      parseGoogleOAuthCallback(
        "http://127.0.0.1:54321/callback?code=auth-code-123&state=wrong",
        "state-ok",
      ),
    ).toMatchObject({ ok: false });

    expect(
      parseGoogleOAuthCallback(
        "http://127.0.0.1:54321/callback?error=access_denied&state=state-ok",
        "state-ok",
      ),
    ).toEqual({ ok: false, message: "Google sign-in was canceled." });

    expect(
      parseGoogleOAuthCallback(
        "http://127.0.0.1:54321/callback?state=state-ok",
        "state-ok",
      ),
    ).toMatchObject({ ok: false });
  });

  it("decodes email from a JWT ID token payload safely without throwing on invalid input", () => {
    const enc = new TextEncoder();
    const header = base64UrlEncode(enc.encode(JSON.stringify({ alg: "RS256" })));
    const payload = base64UrlEncode(
      enc.encode(JSON.stringify({ sub: "123", email: "alice@example.com" })),
    );
    const jwt = `${header}.${payload}.fake-signature`;

    expect(decodeIdTokenEmail(jwt)).toBe("alice@example.com");
    expect(decodeIdTokenEmail(undefined)).toBe(null);
    expect(decodeIdTokenEmail("not.a.valid.jwt")).toBe(null);
    expect(decodeIdTokenEmail("a.!!!.c")).toBe(null);
  });
});
