import { useEffect, useRef } from "react";
import { displayRoot } from "../core/long-paths";

interface NotesFolderDialogProps {
  currentPath: string;
  busy: boolean;
  error: string | null;
  onChangeFolder: () => void;
  onClose: () => void;
}

export function NotesFolderDialog({
  currentPath,
  busy,
  error,
  onChangeFolder,
  onClose,
}: NotesFolderDialogProps) {
  const changeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    changeBtnRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) {
          onClose();
        }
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
        className="dialog notes-folder-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-folder-dialog-title"
      >
        <div id="notes-folder-dialog-title" className="dialog-title">
          Notes folder
        </div>
        <div className="dialog-muted">
          Notes are saved as plain .md files in this folder.
        </div>
        <div className="notes-folder-path">{displayRoot(currentPath)}</div>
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
            onClick={onClose}
          >
            Close
          </button>
          <button
            ref={changeBtnRef}
            type="button"
            className="dialog-btn dialog-btn-primary"
            disabled={busy}
            onClick={onChangeFolder}
          >
            Change…
          </button>
        </div>
      </div>
    </div>
  );
}
