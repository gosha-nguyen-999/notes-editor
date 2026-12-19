import { useEffect, useMemo, useRef, useState } from "react";
import { splitPath } from "../core/pages";
import {
  cleanSnippet,
  formatBreadcrumbTail,
  type SearchResult,
  type Snippet,
} from "../core/search";
import { PageIcon } from "./PageIcon";

interface SearchPanelProps {
  query: string;
  results: SearchResult[];
  recentPaths: string[];
  pageIcons?: Readonly<Record<string, string>>;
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

function renderSnippet(rawSnippet: Snippet) {
  const snippet = cleanSnippet(rawSnippet);
  const before = snippet.text.slice(0, snippet.from);
  const match = snippet.text.slice(snippet.from, snippet.to);
  const after = snippet.text.slice(snippet.to);
  return (
    <>
      {before}
      <mark className="search-snippet-mark">{match}</mark>
      {after}
    </>
  );
}

function parentBreadcrumbInfo(path: string): { tail: string; full: string } {
  const { parent } = splitPath(path);
  if (parent === "") return { tail: "", full: "" };
  return {
    tail: formatBreadcrumbTail(parent, 3),
    full: parent.split("/").join(" › "),
  };
}

export function SearchPanel({
  query,
  results,
  recentPaths,
  pageIcons,
  loading,
  narrow,
  focusTrigger,
  onQueryChange,
  onOpenResult,
  onClose,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(0);

  const hasQuery = query.trim() !== "";

  const navItems = useMemo<NavItem[]>(() => {
    if (!hasQuery) {
      return recentPaths.map((path) => ({
        key: `recent:${path}`,
        path,
        matchIndex: null,
      }));
    }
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
  }, [hasQuery, recentPaths, results]);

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
    setActiveIdx(navItems.length > 0 ? 0 : -1);
  }, [query, navItems.length]);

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

  const countLabel =
    results.length === 1 ? "1 page" : `${results.length} pages`;

  let navCursor = 0;

  const listContent = !hasQuery ? (
    recentPaths.length > 0 ? (
      <>
        <div className="search-section-heading">Recent</div>
        <div className="search-results" role="listbox" aria-label="Recent pages">
          {recentPaths.map((path, idx) => {
            const { name } = splitPath(path);
            const { tail, full } = parentBreadcrumbInfo(path);
            const highlighted = idx === activeIdx;
            return (
              <button
                key={path}
                type="button"
                role="option"
                data-search-nav={idx}
                data-search-path={path}
                aria-selected={highlighted}
                className={`search-page-row${highlighted ? " is-highlighted" : ""}`}
                onClick={() => onOpenResult(path, null)}
              >
                <PageIcon
                  icon={pageIcons?.[path] ?? null}
                  showDefault={true}
                  className="search-page-icon"
                />
                <div className="search-page-info">
                  <span className="search-page-title">{name}</span>
                  {tail && (
                    <span className="search-page-parent" title={full}>
                      {tail}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </>
    ) : (
      <div className="search-empty">Type to search all pages.</div>
    )
  ) : (
    <>
      {!loading && results.length > 0 && (
        <div className="search-count">{countLabel}</div>
      )}
      {loading && results.length === 0 ? (
        <div className="search-empty">Searching…</div>
      ) : results.length === 0 ? (
        <div className="search-empty">No results.</div>
      ) : (
        <div className="search-results" role="listbox" aria-label="Search results">
          {results.map((result) => {
            const { name } = splitPath(result.path);
            const { tail, full } = parentBreadcrumbInfo(result.path);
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
                  <PageIcon
                    icon={pageIcons?.[result.path] ?? null}
                    showDefault={true}
                    className="search-page-icon"
                  />
                  <div className="search-page-info">
                    <span className="search-page-title">{name}</span>
                    {tail && (
                      <span className="search-page-parent" title={full}>
                        {tail}
                      </span>
                    )}
                  </div>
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
            placeholder="Search notes or paste a path…"
            aria-label="Search all pages"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-close-button"
              aria-label="Clear search"
              onClick={() => {
                onQueryChange("");
                inputRef.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </header>
        <div ref={listRef} className="search-body is-narrow">
          {listContent}
        </div>
      </div>
    );
  }

  return (
    <div
      className="search-modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="search-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search all pages"
        onKeyDown={handleKeyDown}
      >
        <div className="search-modal-header">
          <svg
            className="search-modal-icon"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="7"
              cy="7"
              r="4.5"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <line
              x1="10.4"
              y1="10.4"
              x2="14"
              y2="14"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="search-modal-input"
            placeholder="Search notes or paste a path…"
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
      </div>
    </div>
  );
}
