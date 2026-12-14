import { type ReactNode, useEffect, useRef } from "react";

interface ConfirmDialogProps {
  title: string;
  body?: string | null;
  details?: ReactNode;
  muted?: string | null;
  confirmLabel: string;
  confirmTone?: "danger" | "primary";
  secondaryAction?: {
    label: string;
    tone?: "primary" | "neutral";
    onAction: () => Promise<void>;
  };
  error: string | null;
  busy: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  body,
  details,
  muted,
  confirmLabel,
  confirmTone = "danger",
  secondaryAction,
  error,
  busy,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) {
          onCancel();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) {
          void onConfirm();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [busy, onCancel, onConfirm]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        className={`dialog${details ? " dialog-wide" : ""}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div id="confirm-dialog-title" className="dialog-title">
          {title}
        </div>
        {body && <div className="dialog-body">{body}</div>}
        {details && <div className="dialog-details">{details}</div>}
        {muted && <div className="dialog-muted">{muted}</div>}
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button
            ref={cancelRef}
            type="button"
            className="dialog-btn"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          {secondaryAction && (
            <button
              type="button"
              className={
                secondaryAction.tone === "neutral"
                  ? "dialog-btn"
                  : "dialog-btn dialog-btn-primary"
              }
              disabled={busy}
              onClick={() => void secondaryAction.onAction()}
            >
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            className={
              confirmTone === "primary"
                ? "dialog-btn dialog-btn-primary"
                : "dialog-btn dialog-btn-danger"
            }
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
