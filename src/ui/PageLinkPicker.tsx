import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PagePickerItem } from "../editor/page-links-editor";

interface PageLinkPickerProps {
  items: PagePickerItem[];
  highlightedIndex: number;
  anchor: { x: number; y: number };
  onHighlight: (index: number) => void;
  onPick: (path: string) => void;
  onClose: () => void;
}

export function PageLinkPicker({
  items,
  highlightedIndex,
  anchor,
  onHighlight,
  onPick,
  onClose,
}: PageLinkPickerProps) {
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));

  useLayoutEffect(() => {
    if (!pickerRef.current) return;
    const rect = pickerRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    let top = anchor.y;
    if (top > maxTop && anchor.y - rect.height - 28 >= pad) {
      top = anchor.y - rect.height - 28;
    }
    setPos({
      left: Math.min(Math.max(pad, anchor.x), maxLeft),
      top: Math.min(Math.max(pad, top), maxTop),
    });
  }, [anchor, items.length]);

  useEffect(() => {
    const active = rowRefs.current[highlightedIndex];
    active?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={pickerRef}
      className="page-link-picker"
      role="listbox"
      aria-label="Link to page"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      {items.length === 0 ? (
        <div className="page-link-picker-empty">No matching pages.</div>
      ) : (
        items.map((item, idx) => (
          <button
            key={item.path}
            ref={(el) => {
              rowRefs.current[idx] = el;
            }}
            type="button"
            role="option"
            aria-selected={idx === highlightedIndex}
            className={`page-link-picker-row${idx === highlightedIndex ? " is-highlighted" : ""}`}
            onMouseEnter={() => onHighlight(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(item.path);
            }}
          >
            <span className="page-link-picker-name">{item.name}</span>
            {item.parentLabel && (
              <span className="page-link-picker-parent">{item.parentLabel}</span>
            )}
          </button>
        ))
      )}
    </div>
  );
}
