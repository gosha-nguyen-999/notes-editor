import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SlashCommand, SlashCommandId } from "../editor/text-menu";

interface SlashMenuProps {
  items: SlashCommand[];
  highlightedIndex: number;
  anchor: { x: number; y: number };
  onHighlight: (index: number) => void;
  onPick: (commandId: SlashCommandId) => void;
  onClose: () => void;
}

export function SlashMenu({
  items,
  highlightedIndex,
  anchor,
  onHighlight,
  onPick,
  onClose,
}: SlashMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));

  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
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
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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
      ref={menuRef}
      className="slash-menu"
      role="listbox"
      aria-label="Insert block"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      {items.length === 0 ? (
        <div className="slash-menu-empty">No matching commands.</div>
      ) : (
        items.map((item, idx) => (
          <button
            key={item.id}
            ref={(el) => {
              rowRefs.current[idx] = el;
            }}
            type="button"
            role="option"
            aria-selected={idx === highlightedIndex}
            className={`slash-menu-row${idx === highlightedIndex ? " is-highlighted" : ""}`}
            onMouseEnter={() => onHighlight(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(item.id);
            }}
          >
            <span className="slash-menu-main">
              <span className="slash-menu-label">{item.label}</span>
              <span className="slash-menu-desc">{item.description}</span>
            </span>
            {item.shortcut && (
              <span className="slash-menu-shortcut" aria-hidden="true">
                {item.shortcut}
              </span>
            )}
          </button>
        ))
      )}
    </div>
  );
}
