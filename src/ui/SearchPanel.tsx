import { useEffect, useMemo, useRef, useState } from "react";
import { splitPath } from "../core/pages";
import type { SearchResult, Snippet } from "../core/search";

interface SearchPanelProps {
  query: string;
  results: SearchResult[];
  loading: boolean;
  narrow: boolean;
  focusTrigger: number;
  onQueryChange: (q: string) => void;
  onOpenResult: (path: string, matchIndex: number | null) => void;
  onClose: () => void;
}

interface NavItem {
  key: string;
  path: string;
  matchIndex: number | null;
}

function renderSnippet(snippet: Snippet) {
  const before = snippet.text.slice(0, snippet.from);
  const match = snippet.text.slice(snippet.from, snippet.to);
  const after = snippet.text.slice(snippet.to);
  return (
    <>
      {before}
      <strong>{match}</strong>
      {after}
    </>
  );
}

export function SearchPanel({
  query,
  results,
  loading,
  narrow,
  focusTrigger,
  onQueryChange,
  onOpenResult,
  onClose,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(-1);

  const navItems = useMemo<NavItem[]>(() => {
    const out: NavItem[] = [];
    for (const r of results) {
      out.push({
        key: `page:${r.path}`,
        path: r.path,
        matchIndex: r.matchCount > 0 ? 0 : null,
      });
      r.snippets.forEach((_, idx) => {
        out.push({
          key: `snip:${r.path}:${idx}`,
          path: r.path,
          matchIndex: idx,
        });
      });
    }
    return out;
  }, [results]);

  // Focus input when opened or when Ctrl+Shift+F is pressed while already open
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (focusTrigger > 0) {
      input.select();
    }
  }, [focusTrigger]);

  // Reset active highlight when query or results change
  useEffect(() => {
    setActiveIdx(-1);
  }, [query, results]);

  // Keep active item scrolled into view
  useEffect(() => {
    if (activeIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-search-nav="${activeIdx}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === "ArrowDown") {
      if (navItems.length === 0) return;
      e.preventDefault();
      setActiveIdx((prev) =>
        prev < 0 ? 0 : Math.min(prev + 1, navItems.length - 1),
      );
      return;
    }

    if (e.key === "ArrowUp") {
      if (activeIdx <= 0) {
        if (activeIdx === 0) {
          e.preventDefault();
          setActiveIdx(-1);
          inputRef.current?.focus();
        }
        return;
      }
      e.preventDefault();
      setActiveIdx((prev) => prev - 1);
      return;
    }

    if (e.key === "Enter") {
      if (navItems.length === 0) return;
      e.preventDefault();
      const chosen = activeIdx >= 0 ? navItems[activeIdx] : navItems[0];
      if (chosen) {
        onOpenResult(chosen.path, chosen.matchIndex);
      }
    }
  };

  const hasQuery = query.trim() !== "";
  const countLabel =
    results.length === 1 ? "1 page" : `${results.length} pages`;

  let navCursor = 0;

  const listContent = (
    <>
      {hasQuery && !loading && results.length > 0 && (
        <div className="search-count">{countLabel}</div>
      )}
      {loading && hasQuery && results.length === 0 ? (
        <div className="search-empty">Searching…</div>
      ) : hasQuery && results.length === 0 ? (
        <div className="search-empty">No results.</div>
      ) : (
        <div className="search-results" role="listbox" aria-label="Search results">
          {results.map((result) => {
            const { parent, name } = splitPath(result.path);
            const parentLabel =
              parent === "" ? "" : parent.split("/").join(" › ");
            const pageNavIdx = navCursor++;
            const pageHighlighted = pageNavIdx === activeIdx;

            return (
              <div key={result.path} className="search-group">
                <button
                  type="button"
                  role="option"
                  data-search-nav={pageNavIdx}
                  data-search-path={result.path}
                  aria-selected={pageHighlighted}
                  className={`search-page-row${pageHighlighted ? " is-highlighted" : ""}`}
                  onClick={() =>
                    onOpenResult(
                      result.path,
                      result.matchCount > 0 ? 0 : null,
                    )
                  }
                >
                  <span className="search-page-title">{name}</span>
                  {parentLabel && (
                    <span className="search-page-parent">{parentLabel}</span>
                  )}
                  {result.matchCount > 0 && (
                    <span className="search-page-count">
                      {result.matchCount}
                    </span>
                  )}
                </button>
                {result.snippets.map((snippet, idx) => {
                  const snipNavIdx = navCursor++;
                  const snipHighlighted = snipNavIdx === activeIdx;
                  return (
                    <button
                      key={`${result.path}:${idx}`}
                      type="button"
                      role="option"
                      data-search-nav={snipNavIdx}
                      data-search-snippet={`${result.path}:${idx}`}
                      aria-selected={snipHighlighted}
                      className={`search-snippet-row${snipHighlighted ? " is-highlighted" : ""}`}
                      onClick={() => onOpenResult(result.path, idx)}
                    >
                      <span className="search-snippet-text">
                        {renderSnippet(snippet)}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  if (narrow) {
    return (
      <div
        className="search-screen"
        role="dialog"
        aria-modal="true"
        aria-label="Search all pages"
        onKeyDown={handleKeyDown}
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
            placeholder="Search all pages"
            aria-label="Search all pages"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
          />
        </header>
        <div ref={listRef} className="search-body is-narrow">
          {listContent}
        </div>
      </div>
    );
  }

  return (
    <aside className="sidebar" onKeyDown={handleKeyDown}>
      <div className="search-sidebar-header">
        <input
          ref={inputRef}
          type="text"
          className="search-sidebar-input"
          placeholder="Search all pages"
          aria-label="Search all pages"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
        <button
          type="button"
          className="search-close-button"
          aria-label="Close search"
          title="Close (Esc)"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div ref={listRef} className="search-body">
        {listContent}
      </div>
    </aside>
  );
}
