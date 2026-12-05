import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface ToggleMenuProps {
  narrow: boolean;
  anchor: { x: number; y: number } | null;
  defaultOpen: boolean;
  onSetDefault: (open: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function ToggleMenu({
  narrow,
  anchor,
  defaultOpen,
  onSetDefault,
  onRemove,
  onClose,
}: ToggleMenuProps) {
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
      left: Math.min(Math.max(pad, anchor.x - rect.width), maxLeft),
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

  const defaultLabel = defaultOpen ? "Start closed" : "Start open";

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
        <div className="bottom-sheet" role="menu" aria-label="Toggle actions">
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={() => onSetDefault(!defaultOpen)}
          >
            {defaultLabel}
          </button>
          <button
            type="button"
            className="sheet-item"
            role="menuitem"
            onClick={onRemove}
          >
            Remove toggle
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className="row-menu toggle-menu"
      role="menu"
      aria-label="Toggle actions"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={() => onSetDefault(!defaultOpen)}
      >
        {defaultLabel}
      </button>
      <button
        type="button"
        className="row-menu-item"
        role="menuitem"
        onClick={onRemove}
      >
        Remove toggle
      </button>
    </div>
  );
}
