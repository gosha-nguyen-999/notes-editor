import { useEffect, useRef } from "react";
import { APP_NAME } from "../core/app";
import type { TreeNode } from "../core/pages";
import { type NavKey, visibleRows } from "../core/tree-view";

const NAV_KEYS = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

interface PageTreeProps {
  tree: TreeNode[];
  expanded: ReadonlySet<string>;
  openPath: string | null;
  selectedPath: string | null;
  error: string | null;
  onToggleExpand: (path: string) => void;
  onOpenPage: (path: string) => void;
  onSelectPath: (path: string | null) => void;
  onNavigate: (key: NavKey) => void;
}

export function PageTree({
  tree,
  expanded,
  openPath,
  selectedPath,
  error,
  onToggleExpand,
  onOpenPage,
  onSelectPath,
  onNavigate,
}: PageTreeProps) {
  const treeRef = useRef<HTMLDivElement | null>(null);
  const rows = visibleRows(tree, expanded);

  useEffect(() => {
    if (!selectedPath || !treeRef.current) return;
    const el = treeRef.current.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(selectedPath)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedPath]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (NAV_KEYS.has(e.key)) {
      e.preventDefault();
      onNavigate(e.key as NavKey);
      return;
    }
    if (e.key === "Enter" && selectedPath !== null) {
      e.preventDefault();
      onOpenPage(selectedPath);
    }
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">{APP_NAME}</div>
      <div
        ref={treeRef}
        className="tree-list"
        role="tree"
        aria-label="Pages"
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        {error ? (
          <div className="tree-message tree-error">{error}</div>
        ) : rows.length === 0 ? (
          <div className="tree-message">No pages yet</div>
        ) : (
          rows.map((row) => {
            const isOpen = row.path === openPath;
            const isKeyboardSelected =
              row.path === selectedPath && row.path !== openPath;

            const className = [
              "tree-row",
              isOpen ? "is-open" : "",
              isKeyboardSelected ? "is-selected" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <div
                key={row.path}
                data-path={row.path}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                aria-selected={isOpen || row.path === selectedPath}
                className={className}
                style={{
                  paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--indent))`,
                }}
                onClick={() => {
                  treeRef.current?.focus();
                  onSelectPath(row.path);
                  onOpenPage(row.path);
                }}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    className="tree-arrow"
                    tabIndex={-1}
                    aria-label={row.expanded ? "Collapse" : "Expand"}
                    onClick={(e) => {
                      e.stopPropagation();
                      treeRef.current?.focus();
                      onToggleExpand(row.path);
                    }}
                  >
                    {row.expanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="tree-arrow-spacer" aria-hidden="true" />
                )}
                <span className="tree-label">{row.name}</span>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
