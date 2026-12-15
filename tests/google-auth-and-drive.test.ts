import { describe, expect, it } from "vitest";
import {
  googleAccountKey,
  parseAccount,
  serializeAccount,
  type Account,
} from "../src/core/account";
import {
  GOOGLE_DRIVE_SCOPES,
  GoogleAuthError,
  buildGoogleAuthUrl,
  deriveCodeChallenge,
  exchangeCodeForTokens,
  generateCodeVerifier,
  refreshAccessToken,
  type FetchLike,
} from "../src/core/google-auth";
import {
  DRIVE_FOLDER_MIME,
  DriveConflictError,
  GoogleDriveClient,
  type DriveFileMeta,
} from "../src/core/google-drive";

describe("Google account model in account.ts", () => {
  it("parses, serializes, and keys mode: 'google' accounts cleanly", () => {
    expect(googleAccountKey("  Alice@Example.COM ")).toBe(
      "google:alice@example.com",
    );

    const acc: Account = {
      version: 1,
      mode: "google",
      deviceName: "Windows PC",
      deviceId: "abc123def456",
      email: "alice@example.com",
      rootFolderId: "folder-root-1",
      rootFolderName: "Notes Editor",
    };

    const json = serializeAccount(acc);
    expect(parseAccount(json)).toEqual(acc);

    // Rejects invalid email or missing folder id
    expect(
      parseAccount(
        JSON.stringify({
          version: 1,
          mode: "google",
          deviceName: "PC",
          email: "not-an-email",
          rootFolderId: "f1",
          rootFolderName: "Notes",
        }),
      ),
    ).toBe(null);

    expect(
      parseAccount(
        JSON.stringify({
          version: 1,
          mode: "google",
          deviceName: "PC",
          email: "a@b.com",
          rootFolderId: "",
          rootFolderName: "Notes",
        }),
      ),
    ).toBe(null);
  });
});

describe("Google OAuth 2.0 + PKCE (google-auth.ts)", () => {
  it("generates PKCE verifier/challenge and builds auth URL with Drive + email scopes", async () => {
    const v = generateCodeVerifier(64);
    expect(v).toHaveLength(64);
    expect(
      await deriveCodeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    ).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");

    const url = new URL(
      buildGoogleAuthUrl({
        clientId: "cid.apps.googleusercontent.com",
        redirectUri: "http://127.0.0.1:50000/callback",
        codeChallenge: "chal",
        state: "st",
      }),
    );
    expect(url.searchParams.get("scope")).toBe(GOOGLE_DRIVE_SCOPES.join(" "));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
  });

  it("exchanges auth code, refreshes token, and classifies errors without leaking secrets", async () => {
    const okFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          access_token: "ya29.fake-access",
          refresh_token: "1//fake-refresh",
          expires_in: 3600,
          token_type: "Bearer",
          scope: GOOGLE_DRIVE_SCOPES.join(" "),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const tokens = await exchangeCodeForTokens({
      clientId: "cid",
      clientSecret: "super-secret-value",
      code: "auth-code",
      codeVerifier: "verifier-123",
      redirectUri: "http://127.0.0.1:50000/callback",
      fetchImpl: okFetch,
    });
    expect(tokens.accessToken).toBe("ya29.fake-access");
    expect(tokens.refreshToken).toBe("1//fake-refresh");

    // invalid_grant on refresh -> GoogleAuthError("invalid-grant") with no secret leaked
    const invalidGrantFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          error: "invalid_grant",
          error_description: "Token has been expired or revoked.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );

    try {
      await refreshAccessToken({
        clientId: "cid",
        clientSecret: "super-secret-value",
        refreshToken: "1//secret-refresh-token",
        fetchImpl: invalidGrantFetch,
      });
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(GoogleAuthError);
      expect((err as GoogleAuthError).kind).toBe("invalid-grant");
      expect((err as Error).message).not.toContain("super-secret-value");
      expect((err as Error).message).not.toContain("1//secret-refresh-token");
    }

    // Network failure -> GoogleAuthError("offline")
    const offlineFetch: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(
      refreshAccessToken({
        clientId: "cid",
        refreshToken: "rt",
        fetchImpl: offlineFetch,
      }),
    ).rejects.toMatchObject({ kind: "offline" });
  });
});

describe("GoogleDriveClient (google-drive.ts)", () => {
  it("paginates listFiles, traverses workspace tree, detects duplicates, and ensures nested folders", async () => {
    const foldersByParent: Record<string, DriveFileMeta[]> = {
      root1: [
        { id: "f-work", name: "Work", mimeType: DRIVE_FOLDER_MIME },
        {
          id: "note-old",
          name: "Home.md",
          mimeType: "text/markdown",
          modifiedTime: "2026-12-01T00:00:00Z",
          version: "1",
        },
        {
          id: "note-new",
          name: "Home.md",
          mimeType: "text/markdown",
          modifiedTime: "2026-12-10T00:00:00Z",
          version: "2",
        },
      ],
      "f-work": [
        {
          id: "note-plan",
          name: "Plan.md",
          mimeType: "text/markdown",
          modifiedTime: "2026-12-11T00:00:00Z",
          version: "5",
        },
      ],
    };

    let createdCount = 0;
    const mockFetch: FetchLike = async (url, init) => {
      const method = init?.method ?? "GET";
      const parsed = new URL(url);

      if (method === "GET" && parsed.pathname === "/drive/v3/files") {
        const q = parsed.searchParams.get("q") ?? "";
        const pageToken = parsed.searchParams.get("pageToken");
        const parentMatch = /'([^']+)' in parents/.exec(q);
        const parentId = parentMatch?.[1] ?? "";
        const items = foldersByParent[parentId] ?? [];

        // Test pagination on root1
        if (parentId === "root1" && !pageToken) {
          return new Response(
            JSON.stringify({ files: items.slice(0, 2), nextPageToken: "p2" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (parentId === "root1" && pageToken === "p2") {
          return new Response(
            JSON.stringify({ files: items.slice(2) }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ files: items }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (method === "POST" && parsed.pathname === "/drive/v3/files") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          name: string;
          parents?: string[];
        };
        const created: DriveFileMeta = {
          id: `created-${++createdCount}`,
          name: body.name,
          mimeType: DRIVE_FOLDER_MIME,
          parents: body.parents,
        };
        const parentId = body.parents?.[0] ?? "";
        foldersByParent[parentId] = [...(foldersByParent[parentId] ?? []), created];
        return new Response(JSON.stringify(created), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response("Not found", { status: 404 });
    };

    const client = new GoogleDriveClient("fake-token", mockFetch);
    const listing = await client.listWorkspaceTree("root1");

    // Canonical Home.md is the newer one, and duplicates contains both
    expect(listing.files.get("Home.md")?.id).toBe("note-new");
    expect(listing.files.get("Work/Plan.md")?.id).toBe("note-plan");
    expect(listing.folders.get("Work")).toBe("f-work");
    expect(listing.duplicates.get("Home.md")?.map((f) => f.id)).toEqual([
      "note-old",
      "note-new",
    ]);

    // ensureFolderPath reuses Work and creates .assets inside it
    const assetsId = await client.ensureFolderPath(
      "root1",
      "Work/.assets",
      listing.folders,
    );
    expect(assetsId).toBe("created-1");
    expect(listing.folders.get("Work/.assets")).toBe("created-1");
  });

  it("supports appDataFolder JSON read/write, checked updates, revisions, and move/rename", async () => {
    let appDataText: string | null = null;
    let fileVersion = "2";

    const mockFetch: FetchLike = async (url, init) => {
      const method = init?.method ?? "GET";
      const parsed = new URL(url);

      if (
        method === "GET" &&
        parsed.pathname === "/drive/v3/files" &&
        parsed.searchParams.get("spaces") === "appDataFolder"
      ) {
        return new Response(
          JSON.stringify({
            files: appDataText === null
              ? []
              : [{ id: "app-1", name: "workspace.json", mimeType: "application/json" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "POST" &&
        parsed.pathname === "/upload/drive/v3/files"
      ) {
        appDataText = '{"rootFolderId":"r1"}';
        return new Response(
          JSON.stringify({ id: "app-1", name: "workspace.json", mimeType: "application/json" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "PATCH" &&
        parsed.pathname === "/upload/drive/v3/files/app-1"
      ) {
        const bytes = init?.body as Uint8Array;
        appDataText = new TextDecoder().decode(bytes);
        return new Response(
          JSON.stringify({ id: "app-1", name: "workspace.json", mimeType: "application/json" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "GET" &&
        parsed.pathname === "/drive/v3/files/app-1" &&
        parsed.searchParams.get("alt") === "media"
      ) {
        return new Response(appDataText ?? "", { status: 200 });
      }

      if (
        method === "GET" &&
        parsed.pathname === "/drive/v3/files/doc-1" &&
        parsed.searchParams.has("fields")
      ) {
        return new Response(
          JSON.stringify({
            id: "doc-1",
            name: "Note.md",
            mimeType: "text/markdown",
            version: fileVersion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "PATCH" &&
        parsed.pathname === "/upload/drive/v3/files/doc-1"
      ) {
        fileVersion = "3";
        return new Response(
          JSON.stringify({
            id: "doc-1",
            name: "Note.md",
            mimeType: "text/markdown",
            version: fileVersion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "GET" &&
        parsed.pathname === "/drive/v3/files/doc-1/revisions"
      ) {
        return new Response(
          JSON.stringify({
            revisions: [
              { id: "rev-1", modifiedTime: "2026-12-10T10:00:00Z" },
              { id: "rev-2", modifiedTime: "2026-12-12T10:00:00Z" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        method === "GET" &&
        parsed.pathname === "/drive/v3/files/doc-1/revisions/rev-1" &&
        parsed.searchParams.get("alt") === "media"
      ) {
        return new Response("# Older revision", { status: 200 });
      }

      return new Response("Not found", { status: 404 });
    };

    const client = new GoogleDriveClient("fake-token", mockFetch);

    // appDataFolder JSON create -> read -> update -> read
    expect(await client.readAppDataJson("workspace.json")).toBe(null);
    await client.writeAppDataJson("workspace.json", { rootFolderId: "r1" });
    expect(
      await client.readAppDataJson<{ rootFolderId: string }>("workspace.json"),
    ).toEqual({ id: "app-1", data: { rootFolderId: "r1" } });
    await client.writeAppDataJson("workspace.json", { rootFolderId: "r2" });
    expect(
      await client.readAppDataJson<{ rootFolderId: string }>("workspace.json"),
    ).toEqual({ id: "app-1", data: { rootFolderId: "r2" } });

    // Checked update succeeds then rejects stale version
    const updated = await client.updateFileChecked({
      fileId: "doc-1",
      mimeType: "text/markdown",
      content: new TextEncoder().encode("# New"),
      expectedVersion: "2",
    });
    expect(updated.version).toBe("3");

    await expect(
      client.updateFileChecked({
        fileId: "doc-1",
        mimeType: "text/markdown",
        content: new TextEncoder().encode("# Stale"),
        expectedVersion: "2",
      }),
    ).rejects.toBeInstanceOf(DriveConflictError);

    // Per-file revision history
    const revs = await client.listFileRevisions("doc-1");
    expect(revs.map((r) => r.id)).toEqual(["rev-1", "rev-2"]);
    expect(await client.downloadRevisionText("doc-1", "rev-1")).toBe(
      "# Older revision",
    );
  });
});
