import { useEffect, useRef } from "react";

interface QuitOverlayProps {
  mode: "syncing" | "save-failed";
  busy?: boolean;
  onRetrySave?: () => void;
  onQuitAnyway?: () => void;
  onCancel?: () => void;
}

export function QuitOverlay({
  mode,
  busy = false,
  onRetrySave,
  onQuitAnyway,
  onCancel,
}: QuitOverlayProps) {
  const retryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (mode === "save-failed") {
      retryRef.current?.focus();
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== "save-failed" || !onCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [busy, mode, onCancel]);

  if (mode === "syncing") {
    return (
      <div className="modal-backdrop">
        <div
          className="dialog quit-syncing-dialog"
          role="status"
          aria-live="polite"
        >
          <div className="quit-syncing-row">
            <span className="sync-dot is-syncing" aria-hidden="true" />
            <span className="dialog-title quit-syncing-title">
              Syncing before closing…
            </span>
          </div>
          <div className="dialog-muted">
            Waiting up to 5 seconds for pending changes.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop">
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="quit-save-failed-title"
      >
        <div id="quit-save-failed-title" className="dialog-title">
          Some changes couldn&apos;t be saved.
        </div>
        <div className="dialog-body">
          Retry saving before quitting, or quit anyway and lose the unsaved
          changes.
        </div>
        <div className="dialog-actions">
          {onCancel && (
            <button
              type="button"
              className="dialog-btn"
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </button>
          )}
          <button
            ref={retryRef}
            type="button"
            className="dialog-btn dialog-btn-primary"
            disabled={busy}
            onClick={onRetrySave}
          >
            Retry
          </button>
          <button
            type="button"
            className="dialog-btn dialog-btn-danger"
            disabled={busy}
            onClick={onQuitAnyway}
          >
            Quit anyway
          </button>
        </div>
      </div>
    </div>
  );
}
