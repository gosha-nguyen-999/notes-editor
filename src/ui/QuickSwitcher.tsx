import { useEffect, useMemo, useRef, useState } from "react";
import type { TreeNode } from "../core/pages";
import { switcherResults } from "../core/switcher";
import { PageIcon } from "./PageIcon";

interface QuickSwitcherProps {
  tree: TreeNode[];
  recent: string[];
  currentPath: string | null;
  pageIcons?: Readonly<Record<string, string>>;
  narrow: boolean;
  onSelect: (path: string) => void;
  onSearchText?: (query: string) => void;
  onClose: () => void;
}

export function QuickSwitcher({
  tree,
  recent,
  currentPath,
  pageIcons,
  narrow,
  onSelect,
  onSearchText,
  onClose,
}: QuickSwitcherProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(
    () => switcherResults(tree, recent, query, currentPath),
    [tree, recent, query, currentPath],
  );

  // Reset highlight to first row whenever the query or results change
  useEffect(() => {
    setActiveIdx(0);
  }, [query, items.length]);

  // Focus input immediately on both Windows and phone (opens soft keyboard on phone)
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Keep highlighted row scrolled into view
  useEffect(() => {
    if (!listRef.current || items.length === 0) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-switcher-idx="${activeIdx}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, items.length]);

  // Keyboard navigation: wrapping Up/Down, Enter opens, Esc closes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        if (items.length > 0) {
          setActiveIdx((prev) => (prev + 1) % items.length);
        }
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        if (items.length > 0) {
          setActiveIdx((prev) => (prev - 1 + items.length) % items.length);
        }
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        const chosen = items[activeIdx];
        if (chosen) {
          onSelect(chosen.path);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activeIdx, items, onClose, onSelect]);

  const trimmedQuery = query.trim();
  const emptyMessage =
    trimmedQuery === "" ? "Type to find a page." : "No matching pages.";

  const listContent = (
    <>
      {items.length === 0 ? (
        <div className="switcher-empty">{emptyMessage}</div>
      ) : (
        items.map((item, idx) => {
          const isHighlighted = !narrow && idx === activeIdx;
          return (
            <button
              key={item.path}
              type="button"
              role="option"
              data-switcher-idx={idx}
              data-switcher-path={item.path}
              aria-selected={isHighlighted}
              className={`switcher-row${isHighlighted ? " is-highlighted" : ""}`}
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => onSelect(item.path)}
            >
              <span className="switcher-row-main">
                <PageIcon
                  icon={pageIcons?.[item.path] ?? null}
                  showDefault={true}
                  className="switcher-row-icon"
                />
                <span className="switcher-row-name">{item.name}</span>
              </span>
              {item.parentLabel && (
                <span className="switcher-row-parent">{item.parentLabel}</span>
              )}
            </button>
          );
        })
      )}
      {narrow && trimmedQuery !== "" && onSearchText && (
        <button
          type="button"
          className="switcher-row switcher-search-text-row"
          onClick={() => onSearchText(trimmedQuery)}
        >
          <span className="switcher-row-name">
            Search text for &quot;{trimmedQuery}&quot;
          </span>
        </button>
      )}
    </>
  );

  if (narrow) {
    return (
      <div
        className="switcher-screen"
        role="dialog"
        aria-modal="true"
        aria-label="Go to page"
      >
        <header className="page-header switcher-screen-header">
          <button
            type="button"
            className="back-button"
            aria-label="Back to pages"
            onClick={onClose}
          >
            ‹
          </button>
          <input
            ref={inputRef}
            type="text"
            className="switcher-screen-input"
            placeholder="Go to page or paste a path"
            aria-label="Go to page"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </header>
        <div
          ref={listRef}
          className="switcher-list is-narrow"
          role="listbox"
          aria-label="Pages"
        >
          {listContent}
        </div>
      </div>
    );
  }

  return (
    <div
      className="modal-backdrop switcher-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="dialog switcher-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Go to page"
      >
        <input
          ref={inputRef}
          type="text"
          className="dialog-input switcher-input"
          placeholder="Go to page or paste a path"
          aria-label="Go to page"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div
          ref={listRef}
          className="switcher-list"
          role="listbox"
          aria-label="Pages"
        >
          {listContent}
        </div>
      </div>
    </div>
  );
}
