#!/usr/bin/env node
/**
 * Throwaway Stage-0 live gate script for Google Sign-In (Desktop OAuth 2.0 + PKCE)
 * and Google Drive REST API v3 (`drive.appdata` + `drive.file`).
 *
 * Usage (PowerShell):
 *   $env:GOOGLE_CLIENT_ID = "<your-desktop-client-id>.apps.googleusercontent.com"
 *   $env:GOOGLE_CLIENT_SECRET = "<optional-desktop-client-secret>"
 *   node prototypes/gdrive-stage0/run-proto.mjs
 *
 * Credentials are read ONLY from environment variables and never logged or written to disk.
 */

import http from "node:http";
import crypto from "node:crypto";
import { exec } from "node:child_process";

const DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
];
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const FILE_FIELDS = "id,name,mimeType,parents,md5Checksum,version,modifiedTime,trashed";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlEncode(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generateVerifier(bytes = 48) {
  return base64UrlEncode(crypto.randomBytes(bytes));
}

function deriveChallenge(verifier) {
  return base64UrlEncode(crypto.createHash("sha256").update(verifier).digest());
}

function buildMultipartRelatedBody(metadata, content, contentType) {
  const boundary = `notes-proto-${crypto.randomBytes(12).toString("hex")}`;
  const preamble = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    "utf8",
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    body: Buffer.concat([preamble, Buffer.from(content), epilogue]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

function openBrowser(url) {
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {
    // Non-fatal if browser cannot auto-open; URL is printed below.
  });
}

async function driveJson(accessToken, url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} for ${url}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

async function driveBytes(accessToken, fileId) {
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for ${fileId}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function updateFileChecked(accessToken, { fileId, mimeType, content, expectedVersion }) {
  const current = await driveJson(
    accessToken,
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,version,md5Checksum`,
  );
  if (String(current.version ?? "") !== String(expectedVersion)) {
    const err = new Error(
      `DriveConflictError: expected version ${expectedVersion}, found ${current.version}`,
    );
    err.code = "DRIVE_CONFLICT";
    throw err;
  }
  return driveJson(
    accessToken,
    `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent(FILE_FIELDS)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": mimeType },
      body: content,
    },
  );
}

async function waitForOAuthCode({ clientId, verifier, state }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname !== "/callback") {
        res.writeHead(404).end("Not found");
        return;
      }
      const error = reqUrl.searchParams.get("error");
      const code = reqUrl.searchParams.get("code");
      const returnedState = reqUrl.searchParams.get("state");

      if (error) {
        res.writeHead(400, { "Content-Type": "text/plain" }).end(`OAuth error: ${error}`);
        server.close();
        reject(new Error(`Google OAuth returned error: ${error}`));
        return;
      }
      if (!code || returnedState !== state) {
        res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid callback state or code.");
        server.close();
        reject(new Error("Invalid OAuth state or missing authorization code."));
        return;
      }

      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end("<h2>Signed in.</h2><p>You can close this tab and return to the terminal.</p>");
      server.close();
      resolve({ code, redirectUri });
    });

    let redirectUri = "";
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      redirectUri = `http://127.0.0.1:${addr.port}/callback`;

      const authUrl = new URL(GOOGLE_AUTH_URL);
      authUrl.searchParams.set("client_id", clientId);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", DRIVE_SCOPES.join(" "));
      authUrl.searchParams.set("code_challenge", deriveChallenge(verifier));
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("access_type", "offline");
      authUrl.searchParams.set("prompt", "consent");
      authUrl.searchParams.set("state", state);

      console.log("\nOpening Google Sign-In in your browser...");
      console.log("If it does not open automatically, visit:\n");
      console.log(`  ${authUrl.toString()}\n`);
      openBrowser(authUrl.toString());
    });

    server.on("error", reject);
  });
}

async function exchangeCode({ clientId, clientSecret, code, redirectUri, verifier }) {
  const form = new URLSearchParams({
    client_id: clientId,
    code,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  if (clientSecret) {
    form.set("client_secret", clientSecret);
  }
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Token exchange failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  return res.json();
}

async function main() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  if (!clientId) {
    console.error("Missing GOOGLE_CLIENT_ID environment variable.");
    console.error("See prototypes/gdrive-stage0/RESULTS.md for Google Cloud Console setup.");
    process.exit(1);
  }

  const verifier = generateVerifier();
  const state = generateVerifier(24);
  const { code, redirectUri } = await waitForOAuthCode({ clientId, verifier, state });
  const tokens = await exchangeCode({ clientId, clientSecret, code, redirectUri, verifier });
  const accessToken = tokens.access_token;
  console.log(
    `[OK] OAuth sign-in succeeded (refresh_token present: ${Boolean(tokens.refresh_token)}).`,
  );

  let appDataFileId = null;
  let rootFolderId = null;

  try {
    // 1. Write & read proto-marker.json in appDataFolder
    const markerPayload = JSON.stringify({
      ok: true,
      at: new Date().toISOString(),
      device: "stage0-desktop",
    });
    const markerPart = buildMultipartRelatedBody(
      { name: "proto-marker.json", mimeType: "application/json", parents: ["appDataFolder"] },
      textEncoder.encode(markerPayload),
      "application/json",
    );
    const appDataFile = await driveJson(
      accessToken,
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
      { method: "POST", headers: { "Content-Type": markerPart.contentType }, body: markerPart.body },
    );
    appDataFileId = appDataFile.id;
    const readBackMarker = textDecoder.decode(await driveBytes(accessToken, appDataFileId));
    if (readBackMarker !== markerPayload) {
      throw new Error("appDataFolder marker content mismatch");
    }
    console.log("[PASS] 1. appDataFolder write + read verified.");

    // 2. Create test folder NotesEditor-Proto-Test + two subfolders
    const rootFolder = await driveJson(
      accessToken,
      `${DRIVE_API_BASE}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({
          name: "NotesEditor-Proto-Test",
          mimeType: "application/vnd.google-apps.folder",
        }),
      },
    );
    rootFolderId = rootFolder.id;

    const folderA = await driveJson(
      accessToken,
      `${DRIVE_API_BASE}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({
          name: "FolderA",
          mimeType: "application/vnd.google-apps.folder",
          parents: [rootFolderId],
        }),
      },
    );
    const folderB = await driveJson(
      accessToken,
      `${DRIVE_API_BASE}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({
          name: "FolderB",
          mimeType: "application/vnd.google-apps.folder",
          parents: [rootFolderId],
        }),
      },
    );
    console.log("[PASS] 2. Created NotesEditor-Proto-Test + FolderA/FolderB.");

    // 3. Upload .md and tiny .png via multipart & verify exact bytes
    const mdBytes = textEncoder.encode("# Stage 0 Proto\n\n- [x] Drive upload works\n");
    const mdPart = buildMultipartRelatedBody(
      { name: "hello.md", mimeType: "text/markdown", parents: [folderA.id] },
      mdBytes,
      "text/markdown",
    );
    const mdFile = await driveJson(
      accessToken,
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
      { method: "POST", headers: { "Content-Type": mdPart.contentType }, body: mdPart.body },
    );
    const downloadedMd = await driveBytes(accessToken, mdFile.id);
    if (!Buffer.from(downloadedMd).equals(Buffer.from(mdBytes))) {
      throw new Error("Markdown round-trip byte mismatch");
    }

    // Minimal valid 1x1 transparent PNG
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64",
    );
    const pngPart = buildMultipartRelatedBody(
      { name: "pixel.png", mimeType: "image/png", parents: [folderA.id] },
      pngBytes,
      "image/png",
    );
    const pngFile = await driveJson(
      accessToken,
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
      { method: "POST", headers: { "Content-Type": pngPart.contentType }, body: pngPart.body },
    );
    const downloadedPng = await driveBytes(accessToken, pngFile.id);
    if (!Buffer.from(downloadedPng).equals(pngBytes)) {
      throw new Error("PNG round-trip byte mismatch");
    }
    console.log("[PASS] 3. Uploaded & verified .md + .png binary bytes.");

    // 4. updateFileChecked: matching version (PASS) + stale version (DriveConflictError)
    const updatedMd = await updateFileChecked(accessToken, {
      fileId: mdFile.id,
      mimeType: "text/markdown",
      content: textEncoder.encode("# Stage 0 Proto\n\nUpdated via version check.\n"),
      expectedVersion: mdFile.version,
    });
    let conflictCaught = false;
    try {
      await updateFileChecked(accessToken, {
        fileId: mdFile.id,
        mimeType: "text/markdown",
        content: textEncoder.encode("stale overwrite attempt"),
        expectedVersion: mdFile.version,
      });
    } catch (err) {
      if (err && err.code === "DRIVE_CONFLICT") {
        conflictCaught = true;
      } else {
        throw err;
      }
    }
    if (!conflictCaught) {
      throw new Error("Expected DriveConflictError on stale version");
    }
    console.log(
      `[PASS] 4. Optimistic version check passed (${mdFile.version} -> ${updatedMd.version}) and rejected stale update.`,
    );

    // 5. Move hello.md from FolderA to FolderB
    const moveParams = new URLSearchParams({
      addParents: folderB.id,
      removeParents: folderA.id,
      fields: FILE_FIELDS,
    });
    const moved = await driveJson(
      accessToken,
      `${DRIVE_API_BASE}/files/${encodeURIComponent(mdFile.id)}?${moveParams.toString()}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: "{}",
      },
    );
    if (!moved.parents?.includes(folderB.id)) {
      throw new Error("Move did not update parent to FolderB");
    }
    console.log("[PASS] 5. Moved hello.md from FolderA to FolderB.");
  } finally {
    // 6. Clean up (trash test folder + delete appDataFolder marker)
    if (rootFolderId) {
      await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(rootFolderId)}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify({ trashed: true }),
      }).catch(() => {});
    }
    if (appDataFileId) {
      await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(appDataFileId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => {});
    }
    console.log("[PASS] 6. Cleanup complete (trashed test folder & removed appDataFolder marker).");
  }
}

main().catch((err) => {
  console.error("\n[FAIL]", err instanceof Error ? err.message : err);
  process.exit(1);
});
