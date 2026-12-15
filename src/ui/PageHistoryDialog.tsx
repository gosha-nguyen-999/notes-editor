import { useCallback, useEffect, useRef, useState } from "react";
import type { Account } from "../core/account";
import {
  formatHistoryError,
  type PageHistorySource,
  type PageRevision,
} from "../core/page-history";
import { mdPath } from "../core/pages";

interface PageHistoryDialogProps {
  pagePath: string;
  pageTitle: string;
  account: Account | null;
  narrow: boolean;
  loadSource: () => Promise<PageHistorySource>;
  onCopyText: (text: string) => Promise<void>;
  onClose: () => void;
}

function formatRevisionDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const month = d.toLocaleString("en-US", { month: "short" });
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.getFullYear() !== now.getFullYear()) {
    return `${month} ${d.getDate()}, ${d.getFullYear()} ${hh}:${mm}`;
  }
  return `${month} ${d.getDate()}, ${hh}:${mm}`;
}

export function PageHistoryDialog({
  pagePath,
  pageTitle,
  account,
  narrow,
  loadSource,
  onCopyText,
  onClose,
}: PageHistoryDialogProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const sourceRef = useRef<PageHistorySource | null>(null);
  const cacheRef = useRef<Map<string, string | null>>(new Map());
  const listSeqRef = useRef(0);
  const revSeqRef = useRef(0);

  const hasCloudHistory =
    account?.mode === "github" || account?.mode === "google";
  const repoPath = mdPath(pagePath);

  const [loadingList, setLoadingList] = useState(hasCloudHistory);
  const [listError, setListError] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<PageRevision[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [loadingRev, setLoadingRev] = useState(false);
  const [revError, setRevError] = useState<string | null>(null);
  const [revContent, setRevContent] = useState<string | null>(null);

  const loadSourceRef = useRef(loadSource);
  loadSourceRef.current = loadSource;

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

  const fetchRevisionContent = useCallback(
    async (revisionId: string, forceReload = false) => {
      const seq = ++revSeqRef.current;
      setSelectedId(revisionId);
      setRevError(null);

      if (!forceReload && cacheRef.current.has(revisionId)) {
        setLoadingRev(false);
        setRevContent(cacheRef.current.get(revisionId) ?? null);
        return;
      }

      setLoadingRev(true);
      setRevContent(null);

      try {
        const source =
          sourceRef.current ?? (await loadSourceRef.current());
        sourceRef.current = source;
        const text = await source.readRevision(repoPath, revisionId);
        if (revSeqRef.current !== seq) return;
        cacheRef.current.set(revisionId, text);
        setRevContent(text);
      } catch (err: unknown) {
        if (revSeqRef.current !== seq) return;
        setRevError(formatHistoryError(err));
      } finally {
        if (revSeqRef.current === seq) {
          setLoadingRev(false);
        }
      }
    },
    [repoPath],
  );

  const fetchHistoryList = useCallback(async () => {
    if (!hasCloudHistory) return;
    const seq = ++listSeqRef.current;
    revSeqRef.current++;
    sourceRef.current = null;
    setLoadingList(true);
    setListError(null);
    setRevisions([]);
    setSelectedId(null);
    setRevContent(null);
    setRevError(null);
    setLoadingRev(false);

    try {
      const source = await loadSourceRef.current();
      if (listSeqRef.current !== seq) return;
      sourceRef.current = source;
      const list = await source.listRevisions(repoPath);
      if (listSeqRef.current !== seq) return;
      setRevisions(list);
      setLoadingList(false);
      if (list.length > 0) {
        void fetchRevisionContent(list[0].id);
      }
    } catch (err: unknown) {
      if (listSeqRef.current !== seq) return;
      setListError(formatHistoryError(err));
      setLoadingList(false);
    }
  }, [hasCloudHistory, repoPath, fetchRevisionContent]);

  useEffect(() => {
    cacheRef.current.clear();
    if (!hasCloudHistory) {
      setLoadingList(false);
      return;
    }
    void fetchHistoryList();
    return () => {
      listSeqRef.current++;
      revSeqRef.current++;
    };
  }, [hasCloudHistory, repoPath, fetchHistoryList]);

  const selectedRevision =
    selectedId !== null
      ? revisions.find((r) => r.id === selectedId) ?? null
      : null;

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
        className={`dialog page-history-dialog${narrow ? " is-narrow" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-history-title"
      >
        <div className="conflict-list-header">
          <div id="page-history-title" className="dialog-title">
            History — {pageTitle}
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

        {!hasCloudHistory ? (
          <div className="dialog-muted">
            Connect Google Drive or GitHub to view page history.
          </div>
        ) : loadingList ? (
          <div className="dialog-muted">Loading history…</div>
        ) : listError ? (
          <div className="page-history-error-box">
            <div className="dialog-error" role="alert">
              {listError}
            </div>
            <div>
              <button
                type="button"
                className="dialog-btn"
                onClick={() => void fetchHistoryList()}
              >
                Retry
              </button>
            </div>
          </div>
        ) : revisions.length === 0 ? (
          <div className="dialog-muted">
            No synced history for this page yet.
          </div>
        ) : (
          <div className="page-history-body">
            <div
              className="page-history-list"
              role="listbox"
              aria-label="Revisions"
            >
              {revisions.map((rev) => {
                const isSelected = rev.id === selectedId;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`page-history-item${isSelected ? " is-selected" : ""}`}
                    onClick={() => void fetchRevisionContent(rev.id)}
                  >
                    <span className="page-history-date">
                      {formatRevisionDate(rev.date)}
                    </span>
                    <span className="page-history-msg">
                      {rev.message || "Commit"}
                    </span>
                    <span className="page-history-meta">{rev.shortId}</span>
                  </button>
                );
              })}
            </div>

            <div className="page-history-pane">
              <div className="page-history-pane-bar">
                <span className="page-history-pane-info">
                  {selectedRevision
                    ? `${formatRevisionDate(selectedRevision.date)}${selectedRevision.shortId ? ` · ${selectedRevision.shortId}` : ""}`
                    : ""}
                </span>
                <button
                  type="button"
                  className="dialog-btn"
                  disabled={loadingRev || revError !== null || revContent === null}
                  onClick={() => {
                    if (revContent !== null) {
                      void onCopyText(revContent);
                    }
                  }}
                >
                  Copy text
                </button>
              </div>
              <div className="page-history-pane-scroll">
                {loadingRev ? (
                  <div className="dialog-muted">Loading revision…</div>
                ) : revError ? (
                  <div className="page-history-error-box">
                    <div className="dialog-error" role="alert">
                      {revError}
                    </div>
                    <div>
                      <button
                        type="button"
                        className="dialog-btn"
                        onClick={() => {
                          if (selectedId) {
                            void fetchRevisionContent(selectedId, true);
                          }
                        }}
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                ) : revContent === null ? (
                  <div className="dialog-muted">
                    This page was not present at this revision.
                  </div>
                ) : (
                  <pre className="page-history-pre">{revContent}</pre>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
