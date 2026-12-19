import { useEffect, useState } from "react";
import { APP_NAME } from "../core/app";

export interface WelcomeScreenProps {
  onChooseDeviceOnly: () => void;
  onChooseGoogle?: () => void;
  onChooseGitHub: () => void;
  webMode?: boolean;
  onTryDemo?: () => void;
}

export function WelcomeScreen({
  onChooseDeviceOnly,
  onChooseGoogle,
  onChooseGitHub,
  webMode = false,
  onTryDemo,
}: WelcomeScreenProps) {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return (
    <div className="setup-screen">
      <div className="setup-column">
        <div className="setup-header">
          <h1 className="setup-title">{APP_NAME}</h1>
          <p className="setup-subtitle">
            Plain markdown notes, synced to Google Drive or GitHub.
          </p>
        </div>

        <div className="welcome-options">
          {!webMode && (
            <button
              type="button"
              className="welcome-option"
              onClick={onChooseDeviceOnly}
            >
              <span className="welcome-option-title">This device only</span>
              <span className="welcome-option-desc">
                Notes stay on this device. You can connect Google Drive or GitHub later.
              </span>
            </button>
          )}

          {onChooseGoogle && (
            <button
              type="button"
              className={`welcome-option welcome-option-primary${!online ? " is-disabled" : ""}`}
              disabled={!online}
              aria-disabled={!online}
              onClick={onChooseGoogle}
            >
              <span className="welcome-option-title">Continue with Google</span>
              <span className="welcome-option-desc">
                {online
                  ? "Sign in with Google to sync notes via Google Drive."
                  : "Needs an internet connection"}
              </span>
            </button>
          )}

          <button
            type="button"
            className={`welcome-option${!online ? " is-disabled" : ""}`}
            disabled={!online}
            aria-disabled={!online}
            onClick={onChooseGitHub}
          >
            <span className="welcome-option-title">Sync with GitHub</span>
            <span className="welcome-option-desc">
              {online
                ? "Your notes repo keeps every device in step."
                : "Needs an internet connection"}
            </span>
          </button>

          {webMode && onTryDemo && (
            <button
              type="button"
              className="welcome-option"
              onClick={onTryDemo}
            >
              <span className="welcome-option-title">Try demo</span>
              <span className="welcome-option-desc">
                Explore sample notes in your browser. Nothing is uploaded.
              </span>
            </button>
          )}
        </div>

        {webMode && (
          <p className="welcome-web-note">
            Syncs while this tab is open. Clearing browser site data removes
            your local copy and saved sign-in.
          </p>
        )}
      </div>
    </div>
  );
}
