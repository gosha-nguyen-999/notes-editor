import { useEffect, useRef } from "react";
import type { StoredConflict } from "../core/conflicts";
import { isPagePath } from "../core/sync-plan";

interface ConflictListDialogProps {
  conflicts: StoredConflict[];
  narrow: boolean;
  onOpenConflict: (conflict: StoredConflict) => void;
  onClose: () => void;
}

function displayConflictPath(path: string): string {
  const pagePath = isPagePath(path) ? path.slice(0, -3) : path;
  return pagePath.split("/").join(" / ");
}

function conflictReason(kind: StoredConflict["kind"]): string {
  return kind === "add-add"
    ? "created on both devices"
    : "changed on both devices";
}

export function ConflictListDialog({
  conflicts,
  narrow,
  onOpenConflict,
  onClose,
}: ConflictListDialogProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`dialog conflict-list-dialog${narrow ? " is-narrow" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-list-title"
      >
        <div className="conflict-list-header">
          <div id="conflict-list-title" className="dialog-title">
            Pages needing attention
          </div>
          <button
            ref={closeRef}
            type="button"
            className="conflict-compare-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {conflicts.length === 0 ? (
          <div className="dialog-muted">No conflicts left.</div>
        ) : (
          <ul className="conflict-list">
            {conflicts.map((c) => (
              <li key={c.path} className="conflict-list-item">
                <button
                  type="button"
                  className="conflict-list-row"
                  onClick={() => onOpenConflict(c)}
                >
                  <span className="conflict-banner-icon" aria-hidden="true">
                    ⚠
                  </span>
                  <span className="conflict-list-label">
                    <span className="conflict-list-path">
                      {displayConflictPath(c.path)}
                    </span>
                    <span className="conflict-list-reason">
                      {" · "}
                      {conflictReason(c.kind)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
