import { useEffect } from "react";
import type { PublicShareRecord } from "../core/public-shares";

export interface ShareDialogProps {
  pageTitle: string;
  personalUrl: string;
  publicShare: PublicShareRecord | null;
  publicUrl: string | null;
  isDemo: boolean;
  busy: boolean;
  busyAction?: "publish" | "update" | "remove" | null;
  error: string | null;
  onCopyPersonalLink: () => void;
  onCopyPublicLink: () => void;
  onMakePublic: () => void;
  onUpdatePublic: () => void;
  onTurnOffPublic: () => void;
  onClose: () => void;
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ShareDialog({
  pageTitle,
  personalUrl,
  publicShare,
  publicUrl,
  isDemo,
  busy,
  busyAction = null,
  error,
  onCopyPersonalLink,
  onCopyPublicLink,
  onMakePublic,
  onUpdatePublic,
  onTurnOffPublic,
  onClose,
}: ShareDialogProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [busy, onClose]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        className="dialog share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
      >
        <div className="share-dialog-header">
          <h2 id="share-dialog-title" className="dialog-title">
            Share “{pageTitle}”
          </h2>
          <button
            type="button"
            className="share-dialog-close"
            aria-label="Close share dialog"
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <section className="share-section">
          <h3 className="share-section-title">Personal link (only you)</h3>
          <p className="share-section-note">
            Only visible when signed into your account.
          </p>
          <div className="share-url-row">
            <input
              type="text"
              className="share-url-input"
              aria-label="Personal link URL"
              readOnly
              value={personalUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              className="dialog-btn"
              onClick={onCopyPersonalLink}
            >
              Copy link
            </button>
          </div>
        </section>

        <section className="share-section">
          <h3 className="share-section-title">
            Public link (anyone with the link)
          </h3>

          {isDemo ? (
            <p className="share-section-note">
              Sign in with Google Drive or GitHub to create public links.
            </p>
          ) : publicShare === null ? (
            <>
              <p className="share-section-note">
                Publishes a read-only snapshot of this page. Anyone with the
                link can view it. Other notes stay private.
              </p>
              <div className="share-section-actions">
                <button
                  type="button"
                  className="dialog-btn dialog-btn-primary"
                  disabled={busy}
                  onClick={onMakePublic}
                >
                  {busy && busyAction === "publish"
                    ? "Publishing…"
                    : "Make public"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="share-url-row">
                <input
                  type="text"
                  className="share-url-input"
                  aria-label="Public link URL"
                  readOnly
                  value={publicUrl ?? ""}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="dialog-btn dialog-btn-primary"
                  disabled={busy}
                  onClick={onCopyPublicLink}
                >
                  Copy public link
                </button>
              </div>
              <p className="share-section-meta">
                Last updated {formatUpdatedAt(publicShare.updatedAt)}
              </p>
              <div className="share-section-actions">
                <button
                  type="button"
                  className="dialog-btn"
                  disabled={busy}
                  onClick={onUpdatePublic}
                >
                  {busy && busyAction === "update" ? "Updating…" : "Update"}
                </button>
                <button
                  type="button"
                  className="dialog-btn dialog-btn-danger"
                  disabled={busy}
                  onClick={onTurnOffPublic}
                >
                  {busy && busyAction === "remove"
                    ? "Turning off…"
                    : "Turn off"}
                </button>
              </div>
            </>
          )}

          {error && (
            <div className="dialog-error" role="alert">
              {error}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
