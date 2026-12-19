import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface RowMenuProps {
  narrow: boolean;
  anchor: { x: number; y: number } | null;
  onFindInPage?: () => void;
  onInsertImage?: () => void;
  onAttachFile?: () => void;
  onKeyboardShortcuts?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  hasIcon?: boolean;
  onChangeIcon?: () => void;
  onNewSubPage: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onCopyLink: () => void;
  onCopyWebLink?: () => void;
  onShare?: () => void;
  onCopyFormatted: () => void;
  onHistory: () => void;
  onMoveTo: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function RowMenu({
  narrow,
  anchor,
  onFindInPage,
  onInsertImage,
  onAttachFile,
  onKeyboardShortcuts,
  isFavorite = false,
  onToggleFavorite,
  hasIcon = false,
  onChangeIcon,
  onNewSubPage,
  onRename,
  onDuplicate,
  onCopyLink,
  onCopyWebLink,
  onShare,
  onCopyFormatted,
  onHistory,
  onMoveTo,
  onDelete,
  onClose,
}: RowMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor?.x ?? 0,
    top: anchor?.y ?? 0,
  }));

  // Clamp popup menu inside viewport on wide layout
  useLayoutEffect(() => {
    if (narrow || !anchor || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, anchor.x), maxLeft),
      top: Math.min(Math.max(pad, anchor.y), maxTop),
    });
  }, [narrow, anchor]);

  // Close on Escape and (wide layout) click outside
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (narrow) return;
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [narrow, onClose]);

  if (narrow) {
    return (
      <div
        className="modal-backdrop sheet-backdrop"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div className="bottom-sheet" role="menu" aria-label="Page actions">
          {onFindInPage && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onFindInPage}
            >
              Find in page
            </button>
          )}
          {onInsertImage && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onInsertImage}
            >
              Insert image…
            </button>
          )}
          {onAttachFile && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onAttachFile}
            >
              Attach file…
            </button>
          )}
          {onKeyboardShortcuts && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onKeyboardShortcuts}
            >
              Keyboard shortcuts
            </button>
          )}
          {onToggleFavorite && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onToggleFavorite}
            >
              {isFavorite ? "Remove from favorites" : "Add to favorites"}
            </button>
          )}
          {onChangeIcon && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onChangeIcon}
            >
              {hasIcon ? "Change icon…" : "Add icon…"}
            </button>
          )}
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onNewSubPage}
          >
            New sub-page
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onRename}
          >
            Rename
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onDuplicate}
          >
            Duplicate
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onCopyLink}
          >
            Copy link
          </button>
          {onCopyWebLink && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onCopyWebLink}
            >
              Copy web link
            </button>
          )}
          {onShare && (
            <button
              type="button"
              className="sheet-item"
              role="menuitem"
              onClick={onShare}
            >
              Share…
            </button>
          )}
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onCopyFormatted}
          >
            Copy as formatted text
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onHistory}
          >
            History
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onMoveTo}
          >
            Move to…
          </button>
          <button
            type="button"
            className="sheet-item is-danger"
            role="menuitem"
            onClick={onDelete}
          >
            Delete
          </button>
          <div className="sheet-divider" />
          <button
            type="button"
            className="sheet-item sheet-cancel"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className="row-menu"
      role="menu"
      aria-label="Page actions"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      {onToggleFavorite && (
        <button
          type="button"
          className="row-menu-item"
          role="menuitem"
          onClick={onToggleFavorite}
        >
          {isFavorite ? "Remove from favorites" : "Add to favorites"}
        </button>
      )}
      {onChangeIcon && (
        <button
          type="button"
          className="row-menu-item"
          role="menuitem"
          onClick={onChangeIcon}
        >
          {hasIcon ? "Change icon…" : "Add icon…"}
        </button>
      )}
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onNewSubPage}
      >
        New sub-page
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onRename}
      >
        Rename
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onDuplicate}
      >
        Duplicate
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onCopyLink}
      >
        Copy link
      </button>
      {onCopyWebLink && (
        <button
          type="button"
          className="row-menu-item"
          role="menuitem"
          onClick={onCopyWebLink}
        >
          Copy web link
        </button>
      )}
      {onShare && (
        <button
          type="button"
          className="row-menu-item"
          role="menuitem"
          onClick={onShare}
        >
          Share…
        </button>
      )}
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onCopyFormatted}
      >
        Copy as formatted text
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onHistory}
      >
        History
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onMoveTo}
      >
        Move to…
      </button>
      <button
        type="button"
        className="row-menu-item is-danger"
        role="menuitem"
        onClick={onDelete}
      >
        Delete
      </button>
    </div>
  );
}
