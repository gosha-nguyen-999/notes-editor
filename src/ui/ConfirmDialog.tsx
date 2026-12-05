import { useEffect, useRef } from "react";

interface ConfirmDialogProps {
  pageName: string;
  subPageCount: number;
  error: string | null;
  busy: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  pageName,
  subPageCount,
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

  const subPageLine =
    subPageCount === 1
      ? "Its 1 sub-page will be deleted too."
      : subPageCount > 1
        ? `Its ${subPageCount} sub-pages will be deleted too.`
        : null;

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
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div id="confirm-dialog-title" className="dialog-title">
          Delete &ldquo;{pageName}&rdquo;?
        </div>
        {subPageLine && <div className="dialog-body">{subPageLine}</div>}
        <div className="dialog-muted">This can&apos;t be undone yet.</div>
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
          <button
            type="button"
            className="dialog-btn dialog-btn-danger"
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
