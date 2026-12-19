import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TableMenuAction } from "../editor/tables-extension";

interface TableMenuProps {
  narrow: boolean;
  anchor: { x: number; y: number } | null;
  row: number | null;
  rowCount: number;
  colCount: number;
  onAction: (action: TableMenuAction) => void;
  onClose: () => void;
}

export function TableMenu({
  narrow,
  anchor,
  row,
  rowCount,
  colCount,
  onAction,
  onClose,
}: TableMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor?.x ?? 0,
    top: anchor?.y ?? 0,
  }));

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

  const insertRowAboveDisabled = row === null || row < 0;
  const deleteRowDisabled = rowCount === 0 || row === -1;
  const deleteColDisabled = colCount <= 1;

  const itemClass = narrow ? "sheet-item" : "row-menu-item";
  const dividerClass = narrow ? "sheet-divider" : "row-menu-sep";

  const items = (
    <>
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        disabled={insertRowAboveDisabled}
        onClick={() => onAction("insert-row-above")}
      >
        Insert row above
      </button>
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        onClick={() => onAction("insert-row-below")}
      >
        Insert row below
      </button>
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        disabled={deleteRowDisabled}
        onClick={() => onAction("delete-row")}
      >
        Delete row
      </button>
      <div className={dividerClass} role="separator" />
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        onClick={() => onAction("insert-col-left")}
      >
        Insert column left
      </button>
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        onClick={() => onAction("insert-col-right")}
      >
        Insert column right
      </button>
      <button
        type="button"
        className={itemClass}
        role="menuitem"
        disabled={deleteColDisabled}
        onClick={() => onAction("delete-col")}
      >
        Delete column
      </button>
      <div className={dividerClass} role="separator" />
      <button
        type="button"
        className={`${itemClass} is-danger`}
        role="menuitem"
        onClick={() => onAction("delete-table")}
      >
        Delete table
      </button>
    </>
  );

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
        <div className="bottom-sheet" role="menu" aria-label="Table actions">
          {items}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className="row-menu table-menu"
      role="menu"
      aria-label="Table actions"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      {items}
    </div>
  );
}
