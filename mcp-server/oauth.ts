import {
  base64UrlEncode,
  deriveCodeChallenge,
  generateCodeVerifier,
} from "../src/core/google-auth";
import { constantTimeEqual, type AccessMode } from "./mcp-handler";

export interface OAuthServerConfig {
  /** Passphrase checked on POST /oauth/authorize to approve granting an AI client access. */
  passphrase: string;
  /** Secret used to sign authorization codes, access tokens, and refresh tokens (HMAC-SHA256). */
  signingSecret: string;
  /** Optional clock override for deterministic tests. */
  now?: () => number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

const CODE_TTL_SECS = 5 * 60;
const ACCESS_TTL_SECS = 60 * 60;
const REFRESH_TTL_SECS = 30 * 24 * 60 * 60;

export function isAllowedRedirectUri(uri: string): boolean {
  if (typeof uri !== "string" || !uri.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:") {
    return parsed.hostname.length > 0;
  }
  if (parsed.protocol === "http:") {
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  }
  return false;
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

async function hmacSha256Base64Url(
  data: string,
  secret: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(data));
  return base64UrlEncode(new Uint8Array(sig));
}

export async function signToken(
  payload: Record<string, unknown>,
  signingSecret: string,
): Promise<string> {
  const data = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Base64Url(data, signingSecret);
  return `${data}.${sig}`;
}

export async function verifySignedToken<T extends Record<string, unknown>>(
  token: string,
  signingSecret: string,
  nowMs: number = Date.now(),
): Promise<T | null> {
  if (typeof token !== "string" || !signingSecret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [data, sig] = parts;
  const expectedSig = await hmacSha256Base64Url(data, signingSecret);
  if (!constantTimeEqual(sig, expectedSig)) {
    return null;
  }

  const json = decodeBase64UrlUtf8(data);
  if (json === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.exp === "number" && obj.exp <= Math.floor(nowMs / 1000)) {
    return null;
  }

  return obj as T;
}

export async function verifyOAuthAccessToken(
  token: string,
  signingSecret: string,
  nowMs: number = Date.now(),
): Promise<AccessMode | null> {
  const payload = await verifySignedToken<{ typ?: unknown; mode?: unknown }>(
    token,
    signingSecret,
    nowMs,
  );
  if (!payload || payload.typ !== "access") return null;
  if (payload.mode === "read-only" || payload.mode === "read-write") {
    return payload.mode;
  }
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept",
};

function jsonRes(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function htmlRes(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function renderAuthorizeForm(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  error?: string;
}): string {
  const errorBanner = params.error
    ? `<p style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:10px 12px;border-radius:6px;margin:0 0 16px">${escapeHtml(params.error)}</p>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Authorize Notes Editor MCP</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:48px auto;padding:0 16px;color:#1f2937">
  <h1 style="font-size:20px;margin:0 0 8px">Authorize Notes Editor MCP</h1>
  <p style="font-size:14px;color:#4b5563;margin:0 0 20px">Enter your server passphrase to grant this AI client access to your notes repository.</p>
  ${errorBanner}
  <form method="POST" action="/oauth/authorize" style="display:flex;flex-direction:column;gap:14px">
    <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}">
    <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}">
    <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}">
    <input type="hidden" name="state" value="${escapeHtml(params.state)}">

    <label style="display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:500">
      Passphrase
      <input type="password" name="passphrase" required autocomplete="current-password" style="padding:10px 12px;border:1px solid #d1d5db;border-radius:6px;font-size:15px">
    </label>

    <label style="display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:500">
      Access level
      <select name="mode" style="padding:10px 12px;border:1px solid #d1d5db;border-radius:6px;font-size:15px;background:#fff">
        <option value="read-write">Read and write notes</option>
        <option value="read-only">Read-only (search and read only)</option>
      </select>
    </label>

    <button type="submit" style="padding:10px 16px;border:none;border-radius:6px;background:#2563eb;color:#fff;font-size:15px;font-weight:600;cursor:pointer">Approve access</button>
  </form>
</body>
</html>`;
}

export async function handleOAuthRequest(
  request: Request,
  config: OAuthServerConfig,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = url.origin;
  const nowMs = (config.now ?? Date.now)();
  const nowSec = Math.floor(nowMs / 1000);

  const isOAuthPath =
    path === "/.well-known/oauth-protected-resource" ||
    path === "/.well-known/oauth-protected-resource/mcp" ||
    path === "/.well-known/oauth-authorization-server" ||
    path === "/oauth/register" ||
    path === "/oauth/authorize" ||
    path === "/oauth/token";

  if (!isOAuthPath) {
    return null;
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (
    (path === "/.well-known/oauth-protected-resource" ||
      path === "/.well-known/oauth-protected-resource/mcp") &&
    request.method === "GET"
  ) {
    return jsonRes({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
    });
  }

  if (
    path === "/.well-known/oauth-authorization-server" &&
    request.method === "GET"
  ) {
    return jsonRes({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  }

  if (path === "/oauth/register" && request.method === "POST") {
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return jsonRes(
        { error: "invalid_client_metadata", error_description: "Invalid JSON." },
        400,
      );
    }

    const body =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    const redirectUris = body.redirect_uris;
    if (
      !Array.isArray(redirectUris) ||
      redirectUris.length === 0 ||
      !redirectUris.every(
        (u): u is string => typeof u === "string" && isAllowedRedirectUri(u),
      )
    ) {
      return jsonRes(
        {
          error: "invalid_redirect_uri",
          error_description: "At least one valid redirect_uri is required.",
        },
        400,
      );
    }

    const clientName =
      typeof body.client_name === "string" && body.client_name.trim()
        ? body.client_name.trim()
        : "MCP Client";
    const clientId = `notes-mcp-${generateCodeVerifier(43).slice(0, 24)}`;

    return jsonRes(
      {
        client_id: clientId,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  }

  if (path === "/oauth/authorize" && request.method === "GET") {
    const responseType = url.searchParams.get("response_type") ?? "";
    const clientId = url.searchParams.get("client_id") ?? "";
    const redirectUri = url.searchParams.get("redirect_uri") ?? "";
    const codeChallenge = url.searchParams.get("code_challenge") ?? "";
    const codeChallengeMethod =
      url.searchParams.get("code_challenge_method") ?? "";
    const state = url.searchParams.get("state") ?? "";

    if (
      responseType !== "code" ||
      !isAllowedRedirectUri(redirectUri) ||
      !codeChallenge ||
      codeChallengeMethod !== "S256"
    ) {
      return new Response("Invalid OAuth authorization request.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    return htmlRes(
      renderAuthorizeForm({ clientId, redirectUri, codeChallenge, state }),
      200,
    );
  }

  if (path === "/oauth/authorize" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    const clientId = form.get("client_id") ?? "";
    const redirectUri = form.get("redirect_uri") ?? "";
    const codeChallenge = form.get("code_challenge") ?? "";
    const state = form.get("state") ?? "";
    const passphrase = form.get("passphrase") ?? "";
    const rawMode = form.get("mode") ?? "read-write";

    if (!isAllowedRedirectUri(redirectUri) || !codeChallenge) {
      return new Response("Invalid OAuth authorization request.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (
      !config.passphrase ||
      !constantTimeEqual(passphrase, config.passphrase)
    ) {
      return htmlRes(
        renderAuthorizeForm({
          clientId,
          redirectUri,
          codeChallenge,
          state,
          error: "Incorrect passphrase. Please try again.",
        }),
        401,
      );
    }

    const mode: AccessMode =
      rawMode === "read-only" ? "read-only" : "read-write";
    const code = await signToken(
      {
        typ: "code",
        clientId,
        redirectUri,
        codeChallenge,
        mode,
        exp: nowSec + CODE_TTL_SECS,
      },
      config.signingSecret,
    );

    const target = new URL(redirectUri);
    target.searchParams.set("code", code);
    if (state) {
      target.searchParams.set("state", state);
    }

    return new Response(null, {
      status: 302,
      headers: {
        Location: target.toString(),
        "Cache-Control": "no-store",
      },
    });
  }

  if (path === "/oauth/token" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    const grantType = form.get("grant_type") ?? "";

    if (grantType === "authorization_code") {
      const code = form.get("code") ?? "";
      const redirectUri = form.get("redirect_uri") ?? "";
      const codeVerifier = form.get("code_verifier") ?? "";

      const payload = await verifySignedToken<{
        typ?: unknown;
        redirectUri?: unknown;
        codeChallenge?: unknown;
        mode?: unknown;
      }>(code, config.signingSecret, nowMs);

      if (
        !payload ||
        payload.typ !== "code" ||
        typeof payload.redirectUri !== "string" ||
        typeof payload.codeChallenge !== "string" ||
        (payload.mode !== "read-only" && payload.mode !== "read-write")
      ) {
        return jsonRes(
          {
            error: "invalid_grant",
            error_description: "Invalid or expired authorization code.",
          },
          400,
          { "Cache-Control": "no-store" },
        );
      }

      if (redirectUri !== payload.redirectUri || !codeVerifier) {
        return jsonRes(
          {
            error: "invalid_grant",
            error_description: "Redirect URI or code_verifier mismatch.",
          },
          400,
          { "Cache-Control": "no-store" },
        );
      }

      const computedChallenge = await deriveCodeChallenge(codeVerifier);
      if (!constantTimeEqual(computedChallenge, payload.codeChallenge)) {
        return jsonRes(
          {
            error: "invalid_grant",
            error_description: "PKCE code_verifier verification failed.",
          },
          400,
          { "Cache-Control": "no-store" },
        );
      }

      const mode: AccessMode = payload.mode;
      const accessToken = await signToken(
        { typ: "access", mode, exp: nowSec + ACCESS_TTL_SECS },
        config.signingSecret,
      );
      const refreshToken = await signToken(
        { typ: "refresh", mode, exp: nowSec + REFRESH_TTL_SECS },
        config.signingSecret,
      );

      return jsonRes(
        {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: ACCESS_TTL_SECS,
          refresh_token: refreshToken,
          scope: mode,
        },
        200,
        { "Cache-Control": "no-store" },
      );
    }

    if (grantType === "refresh_token") {
      const refreshTokenIn = form.get("refresh_token") ?? "";
      const payload = await verifySignedToken<{
        typ?: unknown;
        mode?: unknown;
      }>(refreshTokenIn, config.signingSecret, nowMs);

      if (
        !payload ||
        payload.typ !== "refresh" ||
        (payload.mode !== "read-only" && payload.mode !== "read-write")
      ) {
        return jsonRes(
          {
            error: "invalid_grant",
            error_description: "Invalid or expired refresh token.",
          },
          400,
          { "Cache-Control": "no-store" },
        );
      }

      const mode: AccessMode = payload.mode;
      const accessToken = await signToken(
        { typ: "access", mode, exp: nowSec + ACCESS_TTL_SECS },
        config.signingSecret,
      );
      const nextRefreshToken = await signToken(
        { typ: "refresh", mode, exp: nowSec + REFRESH_TTL_SECS },
        config.signingSecret,
      );

      return jsonRes(
        {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: ACCESS_TTL_SECS,
          refresh_token: nextRefreshToken,
          scope: mode,
        },
        200,
        { "Cache-Control": "no-store" },
      );
    }

    return jsonRes(
      {
        error: "invalid_grant",
        error_description: "Unsupported grant_type.",
      },
      400,
      { "Cache-Control": "no-store" },
    );
  }

  return new Response("Method not allowed", { status: 405 });
}
