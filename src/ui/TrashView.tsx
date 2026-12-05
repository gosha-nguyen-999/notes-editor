import { useEffect, useState } from "react";
import { describeTrashItem, type TrashItem } from "../core/trash";
import { NavButtons } from "./NavButtons";

interface TrashViewProps {
  items: TrashItem[];
  error: string | null;
  narrow: boolean;
  busy: boolean;
  canNavBack: boolean;
  canNavForward: boolean;
  onNavBack: () => void;
  onNavForward: () => void;
  onBack: () => void;
  onRestore: (item: TrashItem) => void;
  onDeleteForever: (item: TrashItem) => void;
  onEmptyTrash: () => void;
}

export function TrashView({
  items,
  error,
  narrow,
  busy,
  canNavBack,
  canNavForward,
  onNavBack,
  onNavForward,
  onBack,
  onRestore,
  onDeleteForever,
  onEmptyTrash,
}: TrashViewProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [menuOpen]);

  const now = new Date();
  const isEmpty = items.length === 0;

  return (
    <main className="page-area">
      <header className="page-header">
        {narrow ? (
          <button
            type="button"
            className="back-button"
            aria-label="Back to pages"
            onClick={onBack}
          >
            ‹
          </button>
        ) : (
          <NavButtons
            canBack={canNavBack}
            canForward={canNavForward}
            onBack={onNavBack}
            onForward={onNavForward}
          />
        )}
        <div className="trash-header-title">Trash</div>
        {narrow ? (
          <button
            type="button"
            className="page-menu-button"
            aria-label="Trash actions"
            onClick={() => setMenuOpen(true)}
          >
            ⋯
          </button>
        ) : (
          <button
            type="button"
            className="trash-empty-btn"
            disabled={isEmpty || busy}
            onClick={onEmptyTrash}
          >
            Empty trash
          </button>
        )}
      </header>

      <div className="trash-body">
        <div className="trash-subtitle">
          Pages here are deleted for good after 30 days.
        </div>
        {error && (
          <div className="trash-error" role="alert">
            {error}
          </div>
        )}
        {isEmpty ? (
          <div className="trash-empty">The trash is empty.</div>
        ) : (
          <div className="trash-list" role="list">
            {items.map((item) => (
              <div key={item.id} className="trash-item" role="listitem">
                <div className="trash-item-info">
                  <div className="trash-item-title">{item.title}</div>
                  <div className="trash-item-meta">
                    {describeTrashItem(item, now)}
                  </div>
                </div>
                <div className="trash-item-actions">
                  <button
                    type="button"
                    className="trash-btn"
                    disabled={busy}
                    onClick={() => onRestore(item)}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="trash-btn is-danger"
                    disabled={busy}
                    onClick={() => onDeleteForever(item)}
                  >
                    Delete forever
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {narrow && menuOpen && (
        <div
          className="modal-backdrop sheet-backdrop"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setMenuOpen(false);
            }
          }}
        >
          <div className="bottom-sheet" role="menu" aria-label="Trash actions">
            <button
              type="button"
              className="sheet-item is-danger"
              role="menuitem"
              disabled={isEmpty || busy}
              onClick={() => {
                setMenuOpen(false);
                onEmptyTrash();
              }}
            >
              Empty trash
            </button>
            <div className="sheet-divider" />
            <button
              type="button"
              className="sheet-item sheet-cancel"
              onClick={() => setMenuOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
