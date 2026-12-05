import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "../core/sync-status";

interface SyncLogDialogProps {
  entries: LogEntry[];
  narrow: boolean;
  onClose: () => void;
}

function formatLogTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) {
    return `${hh}:${mm}`;
  }
  const month = d.toLocaleString("en-US", { month: "short" });
  return `${month} ${d.getDate()}, ${hh}:${mm}`;
}

export function SyncLogDialog({
  entries,
  narrow,
  onClose,
}: SyncLogDialogProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());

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

  const toggleIndex = (idx: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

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
        className={`dialog sync-log-dialog${narrow ? " is-narrow" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-log-title"
      >
        <div className="conflict-list-header">
          <div id="sync-log-title" className="dialog-title">
            Sync log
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
        {entries.length === 0 ? (
          <div className="dialog-muted">No syncs recorded yet.</div>
        ) : (
          <ul className="sync-log-list">
            {entries.map((entry, idx) => {
              const hasDetails = entry.details.length > 0;
              const isOpen = expanded.has(idx);
              return (
                <li key={`${entry.at}-${idx}`} className="sync-log-item">
                  <button
                    type="button"
                    className={`sync-log-row${hasDetails ? " has-details" : ""}`}
                    aria-expanded={hasDetails ? isOpen : undefined}
                    onClick={() => {
                      if (hasDetails) toggleIndex(idx);
                    }}
                  >
                    <span className="sync-log-chevron" aria-hidden="true">
                      {hasDetails ? (isOpen ? "▾" : "▸") : ""}
                    </span>
                    <span className="sync-log-time">
                      {formatLogTime(entry.at)}
                    </span>
                    <span
                      className={`sync-log-summary${entry.ok ? "" : " is-error"}`}
                    >
                      {entry.summary}
                    </span>
                  </button>
                  {hasDetails && isOpen && (
                    <ul className="sync-log-details">
                      {entry.details.map((line, i) => (
                        <li key={i} className="sync-log-detail-line">
                          {line}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
