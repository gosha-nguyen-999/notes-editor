import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { filterIconCatalog } from "../core/page-icons";
import { PageIcon } from "./PageIcon";

interface IconPickerProps {
  narrow: boolean;
  anchor: { x: number; y: number } | null;
  currentIcon: string | null;
  onSelect: (icon: string | null) => void;
  onClose: () => void;
}

export function IconPicker({
  narrow,
  anchor,
  currentIcon,
  onSelect,
  onClose,
}: IconPickerProps) {
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor?.x ?? 16,
    top: anchor?.y ?? 16,
  }));

  const { emojis, svgs } = useMemo(() => filterIconCatalog(query), [query]);
  const trimmedQuery = query.trim();
  const hasExactEmojiMatch = useMemo(
    () => emojis.some((e) => e.emoji === trimmedQuery),
    [emojis, trimmedQuery],
  );
  const canUseCustom =
    trimmedQuery.length > 0 &&
    !hasExactEmojiMatch &&
    (emojis.length === 0 && svgs.length === 0
      ? true
      : !/^[a-z0-9\s_-]+$/i.test(trimmedQuery));

  useLayoutEffect(() => {
    if (narrow || !anchor || !pickerRef.current) return;
    const rect = pickerRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, anchor.x), maxLeft),
      top: Math.min(Math.max(pad, anchor.y), maxTop),
    });
  }, [narrow, anchor, emojis.length, svgs.length, currentIcon]);

  useEffect(() => {
    if (!narrow) {
      inputRef.current?.focus();
    }
  }, [narrow]);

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
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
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

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (trimmedQuery === "") return;
    if (canUseCustom) {
      onSelect(trimmedQuery);
    } else if (emojis.length > 0) {
      onSelect(emojis[0].emoji);
    } else if (svgs.length > 0) {
      onSelect(`svg:${svgs[0].id}`);
    } else {
      onSelect(trimmedQuery);
    }
  };

  const body = (
    <>
      <div className="icon-picker-header">
        <input
          ref={inputRef}
          type="text"
          className="icon-picker-input"
          placeholder="Filter or paste emoji…"
          aria-label="Filter icons or paste an emoji"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
        />
        {currentIcon && (
          <button
            type="button"
            className="icon-picker-remove"
            onClick={() => onSelect(null)}
          >
            Remove icon
          </button>
        )}
      </div>

      {canUseCustom && (
        <button
          type="button"
          className="icon-picker-custom-btn"
          onClick={() => onSelect(trimmedQuery)}
        >
          Use &ldquo;{trimmedQuery}&rdquo;
        </button>
      )}

      <div className="icon-picker-scroll">
        {emojis.length > 0 && (
          <div className="icon-picker-section">
            <div className="icon-picker-section-title">Emoji</div>
            <div className="icon-picker-grid" role="listbox" aria-label="Emoji icons">
              {emojis.map((item) => {
                const selected = currentIcon === item.emoji;
                return (
                  <button
                    key={item.emoji}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={item.label}
                    title={item.label}
                    className={`icon-picker-btn${selected ? " is-selected" : ""}`}
                    onClick={() => onSelect(item.emoji)}
                  >
                    <PageIcon icon={item.emoji} size={18} />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {svgs.length > 0 && (
          <div className="icon-picker-section">
            <div className="icon-picker-section-title">Icons</div>
            <div className="icon-picker-grid" role="listbox" aria-label="Monochrome icons">
              {svgs.map((item) => {
                const value = `svg:${item.id}`;
                const selected = currentIcon === value;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={item.label}
                    title={item.label}
                    className={`icon-picker-btn${selected ? " is-selected" : ""}`}
                    onClick={() => onSelect(value)}
                  >
                    <PageIcon icon={value} size={16} />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {emojis.length === 0 && svgs.length === 0 && !canUseCustom && (
          <div className="icon-picker-empty">No matching icons.</div>
        )}
      </div>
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
        <div
          className="bottom-sheet icon-picker-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Choose page icon"
        >
          {body}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={pickerRef}
      className="icon-picker"
      role="dialog"
      aria-label="Choose page icon"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      {body}
    </div>
  );
}
