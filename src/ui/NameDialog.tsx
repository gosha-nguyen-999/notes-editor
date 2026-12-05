import { useEffect, useRef, useState } from "react";

interface NameDialogProps {
  title: string;
  initialValue: string;
  selectAll: boolean;
  error: string | null;
  busy: boolean;
  onClearError: () => void;
  onSubmit: (value: string) => Promise<void>;
  onCancel: () => void;
}

export function NameDialog({
  title,
  initialValue,
  selectAll,
  error,
  busy,
  onClearError,
  onSubmit,
  onCancel,
}: NameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (selectAll) {
      input.select();
    }
  }, [selectAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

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
        role="dialog"
        aria-modal="true"
        aria-labelledby="name-dialog-title"
      >
        <div id="name-dialog-title" className="dialog-title">
          {title}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) {
              void onSubmit(value);
            }
          }}
        >
          <input
            ref={inputRef}
            type="text"
            className={`dialog-input${error ? " has-error" : ""}`}
            placeholder="Page name"
            aria-label="Page name"
            value={value}
            disabled={busy}
            onChange={(e) => {
              setValue(e.target.value);
              if (error !== null) {
                onClearError();
              }
            }}
          />
          {error && (
            <div className="dialog-error" role="alert">
              {error}
            </div>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="dialog-btn"
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="dialog-btn dialog-btn-primary"
              disabled={busy}
            >
              OK
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
