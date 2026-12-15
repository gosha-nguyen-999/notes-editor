/**
 * Production Google OAuth 2.0 + PKCE helpers using standard Web Crypto & fetch.
 * Zero external dependencies and zero DOM/React imports.
 */

export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
  "openid",
  "email",
] as const;

export type GoogleAuthErrorKind =
  | "offline"
  | "invalid-grant"
  | "invalid-client"
  | "rate-limited"
  | "other";

export class GoogleAuthError extends Error {
  readonly kind: GoogleAuthErrorKind;
  readonly status?: number;

  constructor(kind: GoogleAuthErrorKind, message: string, status?: number) {
    super(message);
    this.name = "GoogleAuthError";
    this.kind = kind;
    this.status = status;
  }
}

export interface GoogleTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
  scope?: string;
  idToken?: string;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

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
    (params.scopes ?? GOOGLE_DRIVE_SCOPES).join(" "),
  );
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  return url.toString();
}

async function postTokenForm(
  form: URLSearchParams,
  fetchImpl?: FetchLike,
): Promise<GoogleTokens> {
  const fn: FetchLike =
    fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  let res: Response;
  try {
    res = await fn(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  } catch {
    throw new GoogleAuthError(
      "offline",
      "Couldn't reach Google. Check your internet connection and try again.",
    );
  }

  if (res.status === 429) {
    throw new GoogleAuthError(
      "rate-limited",
      "Google rate limit reached. Wait a moment and try again.",
      429,
    );
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    const raw: unknown = await res.json();
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
      parsed = raw as Record<string, unknown>;
    }
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const errCode = typeof parsed?.error === "string" ? parsed.error : "";
    if ((res.status === 400 || res.status === 401) && errCode === "invalid_grant") {
      throw new GoogleAuthError(
        "invalid-grant",
        "Google sign-in expired or was revoked. Please sign in again.",
        res.status,
      );
    }
    if (
      (res.status === 400 || res.status === 401) &&
      (errCode === "invalid_client" || errCode === "unauthorized_client")
    ) {
      throw new GoogleAuthError(
        "invalid-client",
        "Google OAuth client configuration was rejected.",
        res.status,
      );
    }
    throw new GoogleAuthError(
      "other",
      `Google authentication failed (HTTP ${res.status}).`,
      res.status,
    );
  }

  const accessToken =
    typeof parsed?.access_token === "string" ? parsed.access_token : "";
  if (!accessToken) {
    throw new GoogleAuthError(
      "other",
      "Google token response was missing an access token.",
      res.status,
    );
  }

  const tokens: GoogleTokens = {
    accessToken,
    expiresIn:
      typeof parsed?.expires_in === "number" && Number.isFinite(parsed.expires_in)
        ? parsed.expires_in
        : 3600,
    tokenType:
      typeof parsed?.token_type === "string" ? parsed.token_type : "Bearer",
  };
  if (typeof parsed?.refresh_token === "string" && parsed.refresh_token.length > 0) {
    tokens.refreshToken = parsed.refresh_token;
  }
  if (typeof parsed?.scope === "string" && parsed.scope.length > 0) {
    tokens.scope = parsed.scope;
  }
  if (typeof parsed?.id_token === "string" && parsed.id_token.length > 0) {
    tokens.idToken = parsed.id_token;
  }
  return tokens;
}

/** Exchanges an OAuth 2.0 authorization code + PKCE verifier for Google tokens. */
export async function exchangeCodeForTokens(params: {
  clientId: string;
  clientSecret?: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokens> {
  const form = new URLSearchParams({
    client_id: params.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
  });
  if (params.clientSecret) {
    form.set("client_secret", params.clientSecret);
  }
  return postTokenForm(form, params.fetchImpl);
}

/** Exchanges a stored Google refresh token for a fresh access token. */
export async function refreshAccessToken(params: {
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
}): Promise<GoogleTokens> {
  const form = new URLSearchParams({
    client_id: params.clientId,
    refresh_token: params.refreshToken,
    grant_type: "refresh_token",
  });
  if (params.clientSecret) {
    form.set("client_secret", params.clientSecret);
  }
  return postTokenForm(form, params.fetchImpl);
}
