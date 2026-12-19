import {
  GOOGLE_DRIVE_SCOPES,
  GoogleAuthError,
  type FetchLike,
} from "../core/google-auth";

const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

export interface GisTokenRequestConfig {
  client_id: string;
  scope: string;
  prompt: "" | "consent" | "select_account";
}

export interface GisParsedToken {
  accessToken: string;
  expiresAtMs: number;
  scope: string;
  tokenType: string;
}

export interface StoredWebGoogleToken {
  accessToken: string;
  expiresAtMs: number;
}

interface GisTokenClient {
  requestAccessToken(overrideConfig?: {
    prompt?: "" | "consent" | "select_account";
  }): void;
}

interface GisGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: Record<string, unknown>) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): GisTokenClient;
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

export function buildGisTokenRequest(params: {
  clientId: string;
  scopes?: readonly string[];
  prompt?: "" | "consent" | "select_account";
}): GisTokenRequestConfig {
  const clientId = params.clientId.trim();
  if (clientId.length === 0) {
    throw new GoogleAuthError(
      "invalid-client",
      "Google OAuth Web Client ID cannot be empty.",
    );
  }
  const scopes = params.scopes ?? GOOGLE_DRIVE_SCOPES;
  const scope = scopes.map((s) => s.trim()).filter(Boolean).join(" ");
  if (scope.length === 0) {
    throw new GoogleAuthError(
      "other",
      "At least one Google OAuth scope is required.",
    );
  }
  return {
    client_id: clientId,
    scope,
    prompt: params.prompt ?? "select_account",
  };
}

export function parseGisTokenResponse(
  raw: Record<string, unknown>,
  nowMs: number = Date.now(),
): GisParsedToken {
  if (typeof raw.error === "string" && raw.error.trim().length > 0) {
    const code = raw.error.trim();
    const desc =
      typeof raw.error_description === "string" &&
      raw.error_description.trim().length > 0
        ? `: ${raw.error_description.trim()}`
        : "";
    const kind =
      code === "invalid_client"
        ? "invalid-client"
        : code === "access_denied" ||
            code === "invalid_grant" ||
            code === "interaction_required"
          ? "invalid-grant"
          : "other";
    throw new GoogleAuthError(kind, `Google sign-in failed (${code}${desc})`);
  }

  const accessToken =
    typeof raw.access_token === "string" ? raw.access_token.trim() : "";
  if (accessToken.length === 0) {
    throw new GoogleAuthError(
      "other",
      "Google sign-in response is missing access_token.",
    );
  }

  const rawExpires =
    typeof raw.expires_in === "number"
      ? raw.expires_in
      : typeof raw.expires_in === "string"
        ? Number(raw.expires_in)
        : NaN;
  const expiresIn =
    Number.isFinite(rawExpires) && rawExpires > 0 ? rawExpires : 3600;

  const scope = typeof raw.scope === "string" ? raw.scope : "";
  const tokenType =
    typeof raw.token_type === "string" && raw.token_type.trim().length > 0
      ? raw.token_type.trim()
      : "Bearer";

  return {
    accessToken,
    expiresAtMs: nowMs + Math.round(expiresIn * 1000),
    scope,
    tokenType,
  };
}

export function isGisTokenExpired(
  expiresAtMs: number,
  nowMs: number = Date.now(),
  skewMs = 60_000,
): boolean {
  return nowMs + skewMs >= expiresAtMs;
}

export function serializeWebGoogleToken(token: StoredWebGoogleToken): string {
  return JSON.stringify({
    accessToken: token.accessToken,
    expiresAtMs: token.expiresAtMs,
  });
}

export function parseWebGoogleToken(
  raw: string | null,
): StoredWebGoogleToken | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  const accessToken =
    typeof obj.accessToken === "string" ? obj.accessToken.trim() : "";
  const expiresAtMs = obj.expiresAtMs;
  if (
    accessToken.length === 0 ||
    typeof expiresAtMs !== "number" ||
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= 0
  ) {
    return null;
  }
  return { accessToken, expiresAtMs };
}

export async function fetchGoogleUserEmail(
  accessToken: string,
  fetchImpl?: FetchLike,
): Promise<string> {
  const token = accessToken.trim();
  if (!token) {
    throw new GoogleAuthError("invalid-grant", "Missing Google access token.");
  }

  const doFetch: FetchLike =
    fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  let response: Response;
  try {
    response = await doFetch(GOOGLE_USERINFO_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new GoogleAuthError(
      "offline",
      "Couldn't reach Google to verify your account. Check your internet connection.",
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new GoogleAuthError(
        "invalid-grant",
        "Google sign-in expired or was denied. Please sign in again.",
        response.status,
      );
    }
    if (response.status === 429) {
      throw new GoogleAuthError(
        "rate-limited",
        "Too many requests to Google. Try again in a moment.",
        response.status,
      );
    }
    throw new GoogleAuthError(
      "other",
      `Couldn't fetch Google account email (HTTP ${response.status}).`,
      response.status,
    );
  }

  let body: { email?: unknown } | null = null;
  try {
    body = (await response.json()) as { email?: unknown };
  } catch {
    body = null;
  }

  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email) {
    throw new GoogleAuthError(
      "other",
      "Google did not return an account email. Please try again.",
    );
  }
  return email;
}

function getGisGlobal(): GisGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { google?: GisGlobal }).google;
}

function loadGisScript(): Promise<void> {
  if (getGisGlobal()?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (typeof document === "undefined") {
    return Promise.reject(
      new GoogleAuthError(
        "other",
        "Google browser sign-in requires a browser document.",
      ),
    );
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`,
    );
    const onReady = () => {
      if (getGisGlobal()?.accounts?.oauth2?.initTokenClient) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(
          new GoogleAuthError(
            "other",
            "Google Identity Services loaded without OAuth2 support.",
          ),
        );
      }
    };
    const onError = () => {
      gisLoadPromise = null;
      reject(
        new GoogleAuthError(
          "offline",
          "Couldn't load Google sign-in script. Check your internet connection.",
        ),
      );
    };

    if (existing) {
      existing.addEventListener("load", onReady, { once: true });
      existing.addEventListener("error", onError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", onReady, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestBrowserGoogleAccessToken(params: {
  clientId: string;
  prompt?: "" | "consent" | "select_account";
}): Promise<GisParsedToken> {
  const config = buildGisTokenRequest({
    clientId: params.clientId,
    prompt: params.prompt,
  });

  await loadGisScript();

  const oauth2 = getGisGlobal()?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new GoogleAuthError(
      "other",
      "Google Identity Services is unavailable in this browser.",
    );
  }

  return new Promise<GisParsedToken>((resolve, reject) => {
    let settled = false;
    const finishResolve = (value: GisParsedToken) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const finishReject = (err: GoogleAuthError) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const client = oauth2.initTokenClient({
      client_id: config.client_id,
      scope: config.scope,
      callback: (response) => {
        try {
          finishResolve(parseGisTokenResponse(response));
        } catch (err: unknown) {
          if (err instanceof GoogleAuthError) {
            finishReject(err);
          } else {
            finishReject(
              new GoogleAuthError(
                "other",
                err instanceof Error && err.message
                  ? err.message
                  : "Google sign-in failed.",
              ),
            );
          }
        }
      },
      error_callback: (error) => {
        const errType = error?.type ?? "";
        if (errType === "popup_closed") {
          finishReject(
            new GoogleAuthError(
              "other",
              "Google sign-in was cancelled before finishing.",
            ),
          );
        } else if (errType === "popup_failed_to_open") {
          finishReject(
            new GoogleAuthError(
              "other",
              "Google sign-in popup was blocked by your browser. Allow popups for this site and try again.",
            ),
          );
        } else {
          finishReject(
            new GoogleAuthError(
              "other",
              error?.message || "Couldn't complete Google sign-in.",
            ),
          );
        }
      },
    });

    client.requestAccessToken({ prompt: config.prompt });
  });
}
