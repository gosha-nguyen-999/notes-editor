import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BlockType } from "../editor/text-menu";

export type SelectionInlineAction = "bold" | "italic" | "strike" | "code" | "link";

interface SelectionMenuProps {
  blockType: BlockType;
  multiLine: boolean;
  anchor: { centerX: number; top: number; bottom: number };
  onSetBlockType: (type: BlockType) => void;
  onWrapToggle: () => void;
  onInline: (action: SelectionInlineAction) => void;
  onClose: () => void;
}

const BLOCK_TYPE_SHORT_LABEL: Record<BlockType, string> = {
  text: "Text",
  h1: "H1",
  h2: "H2",
  h3: "H3",
  bullet: "Bullet",
  number: "Numbered",
  check: "To-do",
  quote: "Quote",
};

const TURN_INTO_ITEMS: readonly { type: BlockType; label: string; hint: string }[] = [
  { type: "text", label: "Text", hint: "" },
  { type: "h1", label: "Heading 1", hint: "#" },
  { type: "h2", label: "Heading 2", hint: "##" },
  { type: "h3", label: "Heading 3", hint: "###" },
  { type: "check", label: "To-do list", hint: "[]" },
  { type: "bullet", label: "Bullet list", hint: "-" },
  { type: "number", label: "Numbered list", hint: "1." },
  { type: "quote", label: "Quote", hint: ">" },
];

export function SelectionMenu({
  blockType,
  multiLine,
  anchor,
  onSetBlockType,
  onWrapToggle,
  onInline,
  onClose,
}: SelectionMenuProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [turnIntoOpen, setTurnIntoOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.centerX,
    top: anchor.top - 42,
  }));

  useLayoutEffect(() => {
    if (!barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const pad = 8;
    const desiredLeft = anchor.centerX - rect.width / 2;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const left = Math.min(Math.max(pad, desiredLeft), maxLeft);

    let top = anchor.top - rect.height - 8;
    if (top < pad) {
      top = anchor.bottom + 8;
    }
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    top = Math.min(Math.max(pad, top), maxTop);

    setPos({ left, top });
  }, [anchor, blockType]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (turnIntoOpen) {
          e.preventDefault();
          setTurnIntoOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, turnIntoOpen]);

  return (
    <div
      ref={barRef}
      className="selection-menu"
      role="toolbar"
      aria-label="Text formatting"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <div className="selection-menu-turn-into">
        <button
          type="button"
          className={`selection-menu-btn selection-menu-turn-btn${turnIntoOpen ? " is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={turnIntoOpen}
          title="Turn into"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setTurnIntoOpen((open) => !open)}
        >
          <span>{BLOCK_TYPE_SHORT_LABEL[blockType]}</span>
          <span className="selection-menu-caret" aria-hidden="true">
            ▾
          </span>
        </button>
        {turnIntoOpen && (
          <div className="selection-menu-dropdown" role="menu" aria-label="Turn into">
            {TURN_INTO_ITEMS.map((item) => (
              <button
                key={item.type}
                type="button"
                role="menuitemradio"
                aria-checked={item.type === blockType}
                className={`selection-menu-dropdown-item${item.type === blockType ? " is-active" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSetBlockType(item.type);
                  setTurnIntoOpen(false);
                }}
              >
                <span className="selection-menu-dropdown-label">{item.label}</span>
                {item.hint && (
                  <span className="selection-menu-dropdown-hint" aria-hidden="true">
                    {item.hint}
                  </span>
                )}
              </button>
            ))}
            <div className="selection-menu-dropdown-sep" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="selection-menu-dropdown-item"
              onMouseDown={(e) => {
                e.preventDefault();
                setTurnIntoOpen(false);
                onWrapToggle();
              }}
            >
              <span className="selection-menu-dropdown-label">Toggle block</span>
              <span className="selection-menu-dropdown-hint" aria-hidden="true">
                ▸
              </span>
            </button>
          </div>
        )}
      </div>

      <span className="selection-menu-sep" aria-hidden="true" />

      <button
        type="button"
        className="selection-menu-btn selection-menu-bold"
        aria-label="Bold"
        title="Bold"
        disabled={multiLine}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!multiLine) onInline("bold");
        }}
      >
        B
      </button>
      <button
        type="button"
        className="selection-menu-btn selection-menu-italic"
        aria-label="Italic"
        title="Italic"
        disabled={multiLine}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!multiLine) onInline("italic");
        }}
      >
        I
      </button>
      <button
        type="button"
        className="selection-menu-btn selection-menu-strike"
        aria-label="Strikethrough"
        title="Strikethrough"
        disabled={multiLine}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!multiLine) onInline("strike");
        }}
      >
        S
      </button>
      <button
        type="button"
        className="selection-menu-btn selection-menu-code"
        aria-label="Inline code"
        title="Inline code"
        disabled={multiLine}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!multiLine) onInline("code");
        }}
      >
        &lt;&gt;
      </button>
      <button
        type="button"
        className="selection-menu-btn"
        aria-label="Link"
        title="Link"
        disabled={multiLine}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!multiLine) onInline("link");
        }}
      >
        Link
      </button>
    </div>
  );
}
