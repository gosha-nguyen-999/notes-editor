import { useEffect, useState } from "react";
import { googleAccountKey, type Account } from "../core/account";
import {
  GoogleAuthError,
  buildGoogleAuthUrl,
  deriveCodeChallenge,
  exchangeCodeForTokens,
  generateCodeVerifier,
} from "../core/google-auth";
import { GoogleDriveClient } from "../core/google-drive";
import {
  decodeIdTokenEmail,
  discoverOrCreateWorkspace,
  parseGoogleOAuthCallback,
} from "../core/google-workspace";
import { isWebRuntime, runGoogleOAuthLoopback, saveToken } from "../platform";
import {
  fetchGoogleUserEmail,
  requestBrowserGoogleAccessToken,
  serializeWebGoogleToken,
} from "../platform/web-auth";

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret?: string;
}

export interface ConnectGoogleScreenProps {
  defaultDeviceNameValue: string;
  backLabel?: string;
  onConnected: (
    account: Extract<Account, { mode: "google" }>,
    isExisting: boolean,
    oauthClient: GoogleOAuthClientConfig,
  ) => Promise<void> | void;
  onBack: () => void;
}

const ENV_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? "";
const ENV_WEB_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ??
  "";
const ENV_CLIENT_SECRET =
  (import.meta.env.VITE_GOOGLE_CLIENT_SECRET as string | undefined)?.trim() ??
  "";

export function ConnectGoogleScreen({
  defaultDeviceNameValue,
  backLabel = "Back",
  onConnected,
  onBack,
}: ConnectGoogleScreenProps) {
  const isWeb = isWebRuntime();
  const embeddedClientId = isWeb
    ? ENV_WEB_CLIENT_ID || ENV_CLIENT_ID
    : ENV_CLIENT_ID;
  const hasEmbeddedClient = embeddedClientId.length > 0;

  const [deviceName, setDeviceName] = useState(defaultDeviceNameValue);
  const [deviceNameEdited, setDeviceNameEdited] = useState(false);
  const [clientId, setClientId] = useState(embeddedClientId);
  const [clientSecret, setClientSecret] = useState(ENV_CLIENT_SECRET);
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!deviceNameEdited && defaultDeviceNameValue) {
      setDeviceName(defaultDeviceNameValue);
    }
  }, [defaultDeviceNameValue, deviceNameEdited]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const resolvedClientId = (
      hasEmbeddedClient ? embeddedClientId : clientId
    ).trim();
    const resolvedClientSecret = (
      hasEmbeddedClient ? ENV_CLIENT_SECRET : clientSecret
    ).trim();
    const finalDevice = deviceName.trim() || defaultDeviceNameValue;

    if (!resolvedClientId) {
      setError(
        isWeb
          ? "Enter a Google OAuth Web Client ID."
          : "Enter a Google OAuth Desktop Client ID.",
      );
      return;
    }
    if (!finalDevice) {
      setError("Enter a device name.");
      return;
    }

    setBusy(true);
    setStatusNote(
      isWeb
        ? "Waiting for Google sign-in…"
        : "Waiting for Google sign-in in your browser…",
    );
    try {
      if (isWeb) {
        const gisToken = await requestBrowserGoogleAccessToken({
          clientId: resolvedClientId,
          prompt: "select_account",
        });

        setStatusNote("Completing sign-in…");
        const email = await fetchGoogleUserEmail(gisToken.accessToken);

        setStatusNote("Setting up your Notes Editor folder on Google Drive…");
        const driveClient = new GoogleDriveClient(gisToken.accessToken);
        const workspace = await discoverOrCreateWorkspace(driveClient);

        await saveToken(
          googleAccountKey(email),
          serializeWebGoogleToken({
            accessToken: gisToken.accessToken,
            expiresAtMs: gisToken.expiresAtMs,
          }),
        );

        await onConnected(
          {
            version: 1,
            mode: "google",
            deviceName: finalDevice.slice(0, 40),
            email,
            rootFolderId: workspace.rootFolderId,
            rootFolderName: workspace.rootFolderName,
          },
          workspace.isExisting,
          { clientId: resolvedClientId },
        );
        return;
      }

      const codeVerifier = generateCodeVerifier();
      const codeChallenge = await deriveCodeChallenge(codeVerifier);
      const state = generateCodeVerifier(43);

      const authUrlTemplate = buildGoogleAuthUrl({
        clientId: resolvedClientId,
        redirectUri: "__REDIRECT_URI__",
        codeChallenge,
        state,
      });

      const { callbackUrl, redirectUri } =
        await runGoogleOAuthLoopback(authUrlTemplate);

      const parsedCallback = parseGoogleOAuthCallback(callbackUrl, state);
      if (!parsedCallback.ok) {
        setError(parsedCallback.message);
        return;
      }

      setStatusNote("Completing sign-in…");
      const tokens = await exchangeCodeForTokens({
        clientId: resolvedClientId,
        clientSecret: resolvedClientSecret || undefined,
        code: parsedCallback.code,
        codeVerifier,
        redirectUri,
      });

      const email = decodeIdTokenEmail(tokens.idToken);
      if (!email) {
        setError("Google did not return an account email. Please try again.");
        return;
      }

      if (!tokens.refreshToken) {
        setError(
          "Google did not return a refresh token. Please sign in again and grant access.",
        );
        return;
      }

      setStatusNote("Setting up your Notes Editor folder on Google Drive…");
      const driveClient = new GoogleDriveClient(tokens.accessToken);
      const workspace = await discoverOrCreateWorkspace(driveClient);

      await saveToken(googleAccountKey(email), tokens.refreshToken);

      await onConnected(
        {
          version: 1,
          mode: "google",
          deviceName: finalDevice.slice(0, 40),
          email,
          rootFolderId: workspace.rootFolderId,
          rootFolderName: workspace.rootFolderName,
        },
        workspace.isExisting,
        {
          clientId: resolvedClientId,
          clientSecret: resolvedClientSecret || undefined,
        },
      );
    } catch (err: unknown) {
      if (err instanceof GoogleAuthError) {
        setError(err.message);
      } else if (typeof err === "string" && err.trim()) {
        setError(err);
      } else if (err instanceof Error && err.message.trim()) {
        setError(err.message);
      } else {
        setError("Couldn't complete Google sign-in. Please try again.");
      }
    } finally {
      setBusy(false);
      setStatusNote(null);
    }
  };

  return (
    <div className="setup-screen">
      <form
        className="setup-column connect-form"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div className="setup-header">
          <h1 className="setup-title">Continue with Google</h1>
          <p className="setup-subtitle">
            Sync your plain markdown notes into a Notes Editor folder in your
            Google Drive.
          </p>
        </div>

        <section className="connect-step connect-device-section">
          <label
            className="connect-field-label"
            htmlFor="connect-google-device-input"
          >
            Device name
          </label>
          <input
            id="connect-google-device-input"
            type="text"
            className="connect-input"
            value={deviceName}
            maxLength={40}
            disabled={busy}
            onChange={(e) => {
              setDeviceNameEdited(true);
              setDeviceName(e.target.value);
              if (error) setError(null);
            }}
          />
        </section>

        {!hasEmbeddedClient && (
          <section className="connect-step">
            <div className="connect-step-heading">
              <span>
                {isWeb
                  ? "Google OAuth Web Client"
                  : "Google OAuth Desktop Client"}
              </span>
            </div>
            <p className="connect-template-row">
              {isWeb ? (
                <>
                  Create a <strong>Web application</strong> OAuth 2.0 client in
                  Google Cloud Console with Google Drive API enabled, then paste
                  its Client ID below.
                </>
              ) : (
                <>
                  Create a <strong>Desktop app</strong> OAuth 2.0 client in
                  Google Cloud Console with Google Drive API enabled, then paste
                  its Client ID below.
                </>
              )}
            </p>
            <label
              className="connect-field-label"
              htmlFor="connect-google-client-id"
            >
              Client ID
            </label>
            <input
              id="connect-google-client-id"
              type="text"
              className="connect-input"
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              value={clientId}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setClientId(e.target.value);
                if (error) setError(null);
              }}
            />

            {!isWeb && (
              <>
                <label
                  className="connect-field-label"
                  htmlFor="connect-google-client-secret"
                  style={{ marginTop: 10 }}
                >
                  Client Secret (optional)
                </label>
                <div className="connect-token-wrap">
                  <input
                    id="connect-google-client-secret"
                    type={showSecret ? "text" : "password"}
                    className="connect-input connect-token-input"
                    placeholder="GOCSPX-…"
                    value={clientSecret}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setClientSecret(e.target.value);
                      if (error) setError(null);
                    }}
                  />
                  <button
                    type="button"
                    className="connect-eye-btn"
                    aria-label={showSecret ? "Hide secret" : "Show secret"}
                    title={showSecret ? "Hide secret" : "Show secret"}
                    onClick={() => setShowSecret((v) => !v)}
                  >
                    {showSecret ? (
                      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                        <path
                          d="M3 3l14 14M8.5 8.6A2.5 2.5 0 0011.4 11.5M5.2 6.5C3.4 7.7 2.2 9.4 2 10c.7 1.8 3.6 5.5 8 5.5 1.3 0 2.5-.3 3.5-.8M10 4.5c4.4 0 7.3 3.7 8 5.5-.3.8-1 2-2.2 3.1"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                        <path
                          d="M2 10c.7-1.8 3.6-5.5 8-5.5s7.3 3.7 8 5.5c-.7 1.8-3.6 5.5-8 5.5S2.7 11.8 2 10z"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <circle
                          cx="10"
                          cy="10"
                          r="2.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                      </svg>
                    )}
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {statusNote && (
          <div className="dialog-muted" role="status">
            {statusNote}
          </div>
        )}

        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}

        <div className="connect-actions">
          <button
            type="button"
            className="dialog-btn"
            disabled={busy}
            onClick={onBack}
          >
            {backLabel}
          </button>
          <button
            type="submit"
            className="dialog-btn dialog-btn-primary"
            disabled={busy}
          >
            {busy ? "Signing in…" : "Sign in with Google"}
          </button>
        </div>
      </form>
    </div>
  );
}
