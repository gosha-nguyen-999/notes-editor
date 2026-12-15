import { describe, expect, it } from "vitest";
import {
  DRIVE_SCOPES,
  DriveConflictError,
  DriveProtoClient,
  base64UrlEncode,
  buildGoogleAuthUrl,
  buildMultipartRelatedBody,
  deriveCodeChallenge,
  findDuplicateNames,
  generateCodeVerifier,
  type DriveFileMeta,
  type FetchLike,
} from "../prototypes/gdrive-stage0/gdrive-proto";

describe("Google OAuth PKCE helpers", () => {
  it("encodes base64url without padding and generates valid PKCE verifiers + S256 challenges", async () => {
    expect(base64UrlEncode(new Uint8Array([251, 255, 254]))).toBe("-__-");

    const v = generateCodeVerifier(64);
    expect(v).toHaveLength(64);
    expect(/^[A-Za-z0-9\-._~]+$/.test(v)).toBe(true);

    // RFC 7636 Appendix B test vector
    const rfcVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await deriveCodeChallenge(rfcVerifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("builds a Google OAuth 2.0 authorization URL with PKCE and Drive scopes", () => {
    const url = new URL(
      buildGoogleAuthUrl({
        clientId: "test-client-id.apps.googleusercontent.com",
        redirectUri: "http://127.0.0.1:43210/callback",
        codeChallenge: "abc123",
        state: "state-xyz",
      }),
    );

    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("client_id")).toBe(
      "test-client-id.apps.googleusercontent.com",
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://127.0.0.1:43210/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge")).toBe("abc123");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe(DRIVE_SCOPES.join(" "));
    expect(url.searchParams.get("state")).toBe("state-xyz");
  });
});

describe("Drive multipart upload & duplicate-name detection", () => {
  it("builds a valid multipart/related body preserving arbitrary binary bytes", () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
    const { body, contentType } = buildMultipartRelatedBody(
      { name: "diagram.png", parents: ["folder-1"] },
      pngBytes,
      "image/png",
      "test-boundary",
    );

    expect(contentType).toBe("multipart/related; boundary=test-boundary");
    const text = new TextDecoder("latin1").decode(body);
    expect(text).toContain("--test-boundary\r\n");
    expect(text).toContain("Content-Type: application/json; charset=UTF-8\r\n\r\n");
    expect(text).toContain('"name":"diagram.png"');
    expect(text).toContain("Content-Type: image/png\r\n\r\n");
    expect(text).toContain("\r\n--test-boundary--\r\n");

    // Verify exact raw binary bytes appear untouched inside the body
    const marker = new TextEncoder().encode("Content-Type: image/png\r\n\r\n");
    let start = -1;
    for (let i = 0; i <= body.length - marker.length; i++) {
      let ok = true;
      for (let j = 0; j < marker.length; j++) {
        if (body[i + j] !== marker[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        start = i + marker.length;
        break;
      }
    }
    expect(start).toBeGreaterThan(0);
    expect(body.slice(start, start + pngBytes.length)).toEqual(pngBytes);
  });

  it("detects duplicate non-trashed filenames", () => {
    const files: DriveFileMeta[] = [
      { id: "1", name: "Notes.md", mimeType: "text/markdown" },
      { id: "2", name: "Notes.md", mimeType: "text/markdown" },
      { id: "3", name: "Unique.md", mimeType: "text/markdown" },
      { id: "4", name: "Unique.md", mimeType: "text/markdown", trashed: true },
    ];

    const dups = findDuplicateNames(files);
    expect([...dups.keys()]).toEqual(["Notes.md"]);
    expect(dups.get("Notes.md")?.map((f) => f.id)).toEqual(["1", "2"]);
  });
});

describe("DriveProtoClient", () => {
  it("supports appDataFolder upload, optimistic version check, conflict detection, and move", async () => {
    const calls: { url: string; method: string; auth: string | null }[] = [];
    let currentVersion = "3";

    const mockFetch: FetchLike = async (url, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("Authorization"),
      });

      if (url.includes("/upload/drive/v3/files?uploadType=multipart")) {
        return new Response(
          JSON.stringify({
            id: "file-1",
            name: "devices.json",
            mimeType: "application/json",
            parents: ["appDataFolder"],
            version: "1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("/drive/v3/files/file-1?fields=") && (init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({
            id: "file-1",
            name: "note.md",
            mimeType: "text/markdown",
            version: currentVersion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("/upload/drive/v3/files/file-1?uploadType=media") && init?.method === "PATCH") {
        currentVersion = "4";
        return new Response(
          JSON.stringify({
            id: "file-1",
            name: "note.md",
            mimeType: "text/markdown",
            version: currentVersion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("/drive/v3/files/file-1?") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            id: "file-1",
            name: "note.md",
            mimeType: "text/markdown",
            parents: ["folder-b"],
            version: currentVersion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not found", { status: 404 });
    };

    const client = new DriveProtoClient("fake-access-token", mockFetch);

    // 1. Upload into appDataFolder
    const uploaded = await client.uploadFile({
      name: "devices.json",
      mimeType: "application/json",
      content: new TextEncoder().encode("{}"),
      appData: true,
    });
    expect(uploaded.id).toBe("file-1");
    expect(calls[0].auth).toBe("Bearer fake-access-token");

    // 2. Checked update succeeds when version matches
    const updated = await client.updateFileChecked({
      fileId: "file-1",
      mimeType: "text/markdown",
      content: new TextEncoder().encode("# Updated"),
      expectedVersion: "3",
    });
    expect(updated.version).toBe("4");

    // 3. Checked update throws DriveConflictError when version is stale
    await expect(
      client.updateFileChecked({
        fileId: "file-1",
        mimeType: "text/markdown",
        content: new TextEncoder().encode("# Stale"),
        expectedVersion: "3",
      }),
    ).rejects.toBeInstanceOf(DriveConflictError);

    // 4. Move between folders
    const moved = await client.moveFile("file-1", "folder-b", "folder-a");
    expect(moved.parents).toEqual(["folder-b"]);
  });
});
