import { useEffect, useState } from "react";
import {
  normalizeWebAppUrl,
  type PublicShareRecord,
} from "../core/public-shares";

export interface ShareDialogProps {
  pageTitle: string;
  personalUrl: string;
  publicShare: PublicShareRecord | null;
  publicUrl: string | null;
  isDemo: boolean;
  busy: boolean;
  busyAction?: "publish" | "update" | "remove" | null;
  error: string | null;
  showWebUrlConfig?: boolean;
  webUrl?: string | null;
  onSaveWebUrl?: (nextUrl: string) => void;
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
  showWebUrlConfig = false,
  webUrl = null,
  onSaveWebUrl,
  onCopyPersonalLink,
  onCopyPublicLink,
  onMakePublic,
  onUpdatePublic,
  onTurnOffPublic,
  onClose,
}: ShareDialogProps) {
  const [editingUrl, setEditingUrl] = useState<boolean>(
    () => showWebUrlConfig && !webUrl,
  );
  const [urlDraft, setUrlDraft] = useState<string>(webUrl ?? "");
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    setUrlDraft(webUrl ?? "");
    if (showWebUrlConfig) {
      setEditingUrl(!webUrl);
    }
    setUrlError(null);
  }, [showWebUrlConfig, webUrl]);

  const missingWebUrl = showWebUrlConfig && !webUrl;

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeWebAppUrl(urlDraft);
    if (!normalized) {
      setUrlError("Enter a valid https:// web app URL.");
      return;
    }
    setUrlError(null);
    onSaveWebUrl?.(normalized);
    setEditingUrl(false);
  };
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

        {showWebUrlConfig && (
          <section className="share-section share-web-url">
            <h3 className="share-section-title">Web app URL</h3>
            {editingUrl || !webUrl ? (
              <form
                className="share-web-url-form"
                onSubmit={(e) => handleSaveUrl(e)}
              >
                <p className="share-section-note">
                  Set your deployed web app URL once. It syncs across your
                  devices.
                </p>
                <div className="share-url-row">
                  <input
                    type="url"
                    className="share-url-input"
                    aria-label="Web app URL"
                    placeholder="https://notes-editor.example.workers.dev"
                    value={urlDraft}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setUrlDraft(e.target.value);
                      if (urlError) setUrlError(null);
                    }}
                  />
                  <button
                    type="submit"
                    className="dialog-btn dialog-btn-primary"
                    disabled={busy}
                  >
                    Save
                  </button>
                  {webUrl && (
                    <button
                      type="button"
                      className="dialog-btn"
                      disabled={busy}
                      onClick={() => {
                        setUrlDraft(webUrl);
                        setUrlError(null);
                        setEditingUrl(false);
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
                {urlError && (
                  <div className="dialog-error" role="alert">
                    {urlError}
                  </div>
                )}
              </form>
            ) : (
              <div className="share-web-url-row">
                <span className="share-web-url-value" title={webUrl}>
                  {webUrl}
                </span>
                <button
                  type="button"
                  className="dialog-btn"
                  disabled={busy}
                  onClick={() => {
                    setUrlDraft(webUrl);
                    setUrlError(null);
                    setEditingUrl(true);
                  }}
                >
                  Change
                </button>
              </div>
            )}
          </section>
        )}

        <section className="share-section">
          <h3 className="share-section-title">Personal link (only you)</h3>
          <p className="share-section-note">
            {missingWebUrl
              ? "Set your web app URL above to copy a personal link."
              : "Only visible when signed into your account."}
          </p>
          <div className="share-url-row">
            <input
              type="text"
              className="share-url-input"
              aria-label="Personal link URL"
              readOnly
              disabled={missingWebUrl}
              value={missingWebUrl ? "" : personalUrl}
              placeholder={
                missingWebUrl ? "Set web app URL above first" : undefined
              }
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              className="dialog-btn"
              disabled={missingWebUrl}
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
                {missingWebUrl
                  ? "Set your web app URL above to publish a read-only public snapshot."
                  : "Publishes a read-only snapshot of this page. Anyone with the link can view it. Other notes stay private."}
              </p>
              <div className="share-section-actions">
                <button
                  type="button"
                  className="dialog-btn dialog-btn-primary"
                  disabled={busy || missingWebUrl}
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
                  disabled={missingWebUrl}
                  value={missingWebUrl ? "" : (publicUrl ?? "")}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="dialog-btn dialog-btn-primary"
                  disabled={busy || missingWebUrl}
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
                  disabled={busy || missingWebUrl}
                  onClick={onUpdatePublic}
                >
                  {busy && busyAction === "update" ? "Updating…" : "Update"}
                </button>
                <button
                  type="button"
                  className="dialog-btn dialog-btn-danger"
                  disabled={busy || missingWebUrl}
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
