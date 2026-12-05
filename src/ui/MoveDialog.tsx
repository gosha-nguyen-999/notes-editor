import { useEffect, useMemo, useRef, useState } from "react";
import { moveTargets } from "../core/move-targets";
import type { TreeNode } from "../core/pages";

interface MoveDialogProps {
  pageName: string;
  movingPath: string;
  tree: TreeNode[];
  narrow: boolean;
  error: string | null;
  busy: boolean;
  onClearError: () => void;
  onMove: (newParent: string) => Promise<void>;
  onCancel: () => void;
}

function rowDisplayName(path: string, label: string, hasQuery: boolean): string {
  if (hasQuery || path === "") {
    return label;
  }
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

export function MoveDialog({
  pageName,
  movingPath,
  tree,
  narrow,
  error,
  busy,
  onClearError,
  onMove,
  onCancel,
}: MoveDialogProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const hasQuery = query.trim() !== "";
  const targets = useMemo(
    () => moveTargets(tree, movingPath, query),
    [tree, movingPath, query],
  );

  const firstSelectable = useMemo(
    () => targets.findIndex((t) => !t.current),
    [targets],
  );

  const [activeIdx, setActiveIdx] = useState<number>(firstSelectable);

  // Reset highlight to the first non-current row whenever the filtered list changes
  useEffect(() => {
    setActiveIdx(firstSelectable);
  }, [firstSelectable, query]);

  // Focus search input on Windows (wide); keep keyboard closed on phone (narrow)
  useEffect(() => {
    if (!narrow) {
      inputRef.current?.focus();
    }
  }, [narrow]);

  // Keep highlighted item scrolled into view
  useEffect(() => {
    if (activeIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-move-idx="${activeIdx}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  // Keyboard navigation: Up/Down skip current row, Enter moves, Esc cancels
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) {
          onCancel();
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((prev) => {
          for (let i = prev + 1; i < targets.length; i++) {
            if (!targets[i].current) return i;
          }
          return prev;
        });
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((prev) => {
          const start = prev === -1 ? targets.length : prev;
          for (let i = start - 1; i >= 0; i--) {
            if (!targets[i].current) return i;
          }
          return prev;
        });
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        const target = targets[activeIdx];
        if (target && !target.current) {
          void onMove(target.path);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activeIdx, busy, onCancel, onMove, targets]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        className="dialog move-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-dialog-title"
      >
        <div id="move-dialog-title" className="dialog-title">
          Move &quot;{pageName}&quot; to…
        </div>
        <input
          ref={inputRef}
          type="text"
          className="dialog-input move-search-input"
          placeholder="Search pages"
          aria-label="Search pages"
          value={query}
          disabled={busy}
          onChange={(e) => {
            setQuery(e.target.value);
            if (error !== null) {
              onClearError();
            }
          }}
        />
        <div
          ref={listRef}
          className="move-list"
          role="listbox"
          aria-label="Destination pages"
        >
          {targets.length === 0 ? (
            <div className="move-empty">No matching pages.</div>
          ) : (
            targets.map((target, idx) => {
              const isHighlighted = !target.current && idx === activeIdx;
              const className = [
                "move-row",
                target.current ? "is-current" : "",
                isHighlighted ? "is-highlighted" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <button
                  key={target.path}
                  type="button"
                  role="option"
                  data-move-idx={idx}
                  data-target-path={target.path}
                  aria-selected={isHighlighted}
                  aria-disabled={target.current}
                  disabled={target.current || busy}
                  className={className}
                  style={{
                    paddingLeft: hasQuery
                      ? "var(--space-2)"
                      : `calc(var(--space-2) + ${target.depth} * var(--indent))`,
                  }}
                  onMouseEnter={() => {
                    if (!target.current) {
                      setActiveIdx(idx);
                    }
                  }}
                  onClick={() => {
                    if (target.current || busy) return;
                    setActiveIdx(idx);
                    void onMove(target.path);
                  }}
                >
                  <span className="move-row-label">
                    {rowDisplayName(target.path, target.label, hasQuery)}
                  </span>
                  {target.current && (
                    <span className="move-row-current">(current)</span>
                  )}
                </button>
              );
            })
          )}
        </div>
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="dialog-btn"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
