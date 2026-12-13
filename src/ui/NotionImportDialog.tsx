import { useCallback, useEffect, useRef, useState } from "react";
import type {
  NotionImportProgress,
  NotionImportResult,
} from "../core/notion-import";
import {
  formatImportError,
  formatImportProgress,
  formatImportSummary,
  groupImportWarnings,
} from "../core/notion-import-ui";

interface NotionImportDialogProps {
  narrow: boolean;
  onPickZip: () => Promise<{ name: string; bytes: Uint8Array } | null>;
  onRunImport: (
    zipBytes: Uint8Array,
    onProgress: (progress: NotionImportProgress) => void,
  ) => Promise<{ result: NotionImportResult; firstPagePath: string | null }>;
  onOpenImported: (path: string) => void;
  onClose: () => void;
}

type DialogPhase =
  | { kind: "idle" }
  | { kind: "importing"; fileName: string; progress: NotionImportProgress }
  | {
      kind: "done";
      fileName: string;
      result: NotionImportResult;
      firstPagePath: string | null;
    }
  | { kind: "error"; message: string };

export function NotionImportDialog({
  narrow,
  onPickZip,
  onRunImport,
  onOpenImported,
  onClose,
}: NotionImportDialogProps) {
  const [phase, setPhase] = useState<DialogPhase>({ kind: "idle" });
  const [warningsOpen, setWarningsOpen] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const primaryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    primaryRef.current?.focus();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isImporting = phase.kind === "importing";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!isImporting) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isImporting, onClose]);

  const handleChooseFile = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const picked = await onPickZip();
      if (!picked || !mountedRef.current) {
        return;
      }

      setWarningsOpen(false);
      setPhase({
        kind: "importing",
        fileName: picked.name,
        progress: { phase: "extracting", done: 0, total: 1 },
      });

      // Yield a macrotask so "Unpacking zip…" paints before synchronous unzip begins
      await new Promise((r) => setTimeout(r, 0));
      if (!mountedRef.current) return;

      const { result, firstPagePath } = await onRunImport(
        picked.bytes,
        (progress) => {
          if (!mountedRef.current) return;
          setPhase({
            kind: "importing",
            fileName: picked.name,
            progress,
          });
        },
      );
      if (!mountedRef.current) return;
      setPhase({
        kind: "done",
        fileName: picked.name,
        result,
        firstPagePath,
      });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setPhase({
        kind: "error",
        message: formatImportError(err),
      });
    } finally {
      busyRef.current = false;
    }
  }, [onPickZip, onRunImport]);

  const summary = phase.kind === "done" ? formatImportSummary(phase.result) : null;
  const warningGroups =
    phase.kind === "done" ? groupImportWarnings(phase.result.warnings) : [];
  const warningCount = phase.kind === "done" ? phase.result.warnings.length : 0;

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !isImporting) {
          onClose();
        }
      }}
    >
      <div
        className={`dialog notion-import-dialog${narrow ? " is-narrow" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notion-import-title"
      >
        <h2 id="notion-import-title" className="dialog-title">
          Import from Notion
        </h2>

        {phase.kind === "idle" && (
          <>
            <p className="dialog-body">
              Export your Notion pages as <strong>HTML</strong> (recommended,
              keeps toggles) or <strong>Markdown &amp; CSV</strong>, then choose
              the <code>.zip</code> file below.
            </p>
            <p className="dialog-body notion-import-note">
              Your existing notes won&apos;t be changed — imported pages go into
              a new folder.
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="dialog-btn"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                ref={primaryRef}
                type="button"
                className="dialog-btn dialog-btn-primary"
                onClick={() => void handleChooseFile()}
              >
                Choose .zip file…
              </button>
            </div>
          </>
        )}

        {phase.kind === "importing" && (
          <div className="notion-import-progress-box">
            <div className="notion-import-filename" title={phase.fileName}>
              {phase.fileName}
            </div>
            <div className="notion-import-status">
              {formatImportProgress(phase.progress)}
            </div>
            {phase.progress.currentPage && (
              <div
                className="notion-import-current"
                title={phase.progress.currentPage}
              >
                {phase.progress.currentPage}
              </div>
            )}
            <div
              className="notion-import-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, phase.progress.total)}
              aria-valuenow={
                phase.progress.phase === "importing"
                  ? phase.progress.done
                  : undefined
              }
            >
              <div
                className={`notion-import-progress-fill${
                  phase.progress.phase === "extracting"
                    ? " is-indeterminate"
                    : ""
                }`}
                style={
                  phase.progress.phase === "importing" &&
                  phase.progress.total > 0
                    ? {
                        width: `${Math.min(
                          100,
                          Math.round(
                            (phase.progress.done / phase.progress.total) * 100,
                          ),
                        )}%`,
                      }
                    : undefined
                }
              />
            </div>
          </div>
        )}

        {phase.kind === "done" && summary && (
          <>
            <div className="notion-import-summary">
              <div className="notion-import-headline">{summary.headline}</div>
              <div className="notion-import-details">{summary.details}</div>
            </div>

            {summary.hasWarnings && (
              <div className="notion-import-warnings">
                <button
                  type="button"
                  className="notion-import-warnings-toggle"
                  aria-expanded={warningsOpen}
                  onClick={() => setWarningsOpen((open) => !open)}
                >
                  <span>
                    ⚠ {warningCount}{" "}
                    {warningCount === 1 ? "warning" : "warnings"}
                  </span>
                  <span className="notion-import-warnings-chevron" aria-hidden="true">
                    {warningsOpen ? "▾" : "▸"}
                  </span>
                </button>
                {warningsOpen && (
                  <div className="notion-import-warning-list">
                    {warningGroups.map((group) => (
                      <div key={group.reason} className="notion-import-warning-group">
                        <div className="notion-import-warning-group-label">
                          {group.label} ({group.items.length})
                        </div>
                        <ul className="notion-import-warning-items">
                          {group.items.map((item, idx) => (
                            <li key={`${group.reason}-${idx}`}>
                              {item.message || item.sourcePath}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="dialog-actions">
              <button
                type="button"
                className="dialog-btn"
                onClick={onClose}
              >
                Close
              </button>
              {phase.result.pagesImported > 0 && (
                <button
                  type="button"
                  className="dialog-btn dialog-btn-primary"
                  onClick={() =>
                    onOpenImported(
                      phase.firstPagePath ?? phase.result.rootPath,
                    )
                  }
                >
                  Open imported notes
                </button>
              )}
            </div>
          </>
        )}

        {phase.kind === "error" && (
          <>
            <div className="notion-import-error" role="alert">
              {phase.message}
            </div>
            <div className="dialog-actions">
              <button
                type="button"
                className="dialog-btn"
                onClick={onClose}
              >
                Close
              </button>
              <button
                type="button"
                className="dialog-btn dialog-btn-primary"
                onClick={() => void handleChooseFile()}
              >
                Try another file…
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
