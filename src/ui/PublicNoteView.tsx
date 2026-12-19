import { useEffect, useMemo, useState } from "react";
import { APP_NAME } from "../core/app";
import {
  fetchPublicShare,
  renderPublicMarkdownHtml,
  type PublicShareSnapshot,
} from "../core/public-shares";
import { PageIcon } from "./PageIcon";

export interface PublicNoteViewProps {
  shareId: string;
  onOpenApp: () => void;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error"; message: string }
  | { kind: "loaded"; snapshot: PublicShareSnapshot };

function formatUpdatedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function PublicNoteView({ shareId, onOpenApp }: PublicNoteViewProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });

    void fetchPublicShare({ id: shareId })
      .then((snapshot) => {
        if (cancelled) return;
        if (snapshot === null) {
          setState({ kind: "not-found" });
        } else {
          setState({ kind: "loaded", snapshot });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't load this public note.";
        setState({ kind: "error", message });
      });

    return () => {
      cancelled = true;
    };
  }, [shareId, reloadNonce]);

  const renderedHtml = useMemo(() => {
    if (state.kind !== "loaded") return "";
    return renderPublicMarkdownHtml(state.snapshot.markdown);
  }, [state]);

  return (
    <div className="public-note-page">
      <header className="public-note-header">
        <div className="public-note-header-left">
          <span className="public-note-brand">{APP_NAME}</span>
          <span className="public-note-pill">Public read-only snapshot</span>
        </div>
        <button type="button" className="dialog-btn" onClick={onOpenApp}>
          Open app
        </button>
      </header>

      <main className="public-note-main">
        {state.kind === "loading" && (
          <div className="public-note-state">Loading shared note…</div>
        )}

        {state.kind === "not-found" && (
          <div className="public-note-state">
            <p className="public-note-state-title">
              This public link is no longer available.
            </p>
            <button
              type="button"
              className="dialog-btn dialog-btn-primary"
              onClick={onOpenApp}
            >
              Open app
            </button>
          </div>
        )}

        {state.kind === "error" && (
          <div className="public-note-state" role="alert">
            <p className="public-note-state-title">{state.message}</p>
            <button
              type="button"
              className="dialog-btn"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {state.kind === "loaded" && (
          <article className="public-note-article">
            <div className="public-note-heading-row">
              {state.snapshot.icon && (
                <PageIcon
                  icon={state.snapshot.icon}
                  size={28}
                  showDefault={false}
                />
              )}
              <h1 className="public-note-title">{state.snapshot.title}</h1>
            </div>
            <div className="public-note-meta">
              Updated {formatUpdatedDate(state.snapshot.updatedAt)}
            </div>
            <div
              className="public-note-body"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          </article>
        )}
      </main>
    </div>
  );
}
