import {
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  formatDisplayPath,
  resolveBreadcrumbPath,
} from "../core/page-paths";
import type { TreeNode } from "../core/pages";
import { breadcrumb, collapseBreadcrumb } from "../core/tree-view";
import { PageIcon } from "./PageIcon";

interface BreadcrumbProps {
  path: string;
  narrow: boolean;
  tree?: TreeNode[];
  pageIcons?: Readonly<Record<string, string>>;
  currentIcon?: string | null;
  onOpenIconPicker?: (anchor: { x: number; y: number } | null) => void;
  onOpenPage: (path: string) => void;
  onCopyPath?: (displayPath: string) => void;
  onCopyLink?: (path: string) => void;
  onCopyWebLink?: (path: string) => void;
  onNotice?: (message: string) => void;
  onBack?: () => void;
  onOpenMenu?: () => void;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
}

export function Breadcrumb({
  path,
  narrow,
  tree = [],
  pageIcons,
  currentIcon = null,
  onOpenIconPicker,
  onOpenPage,
  onCopyPath,
  onCopyLink,
  onCopyWebLink,
  onNotice,
  onBack,
  onOpenMenu,
  leftSlot,
  rightSlot,
}: BreadcrumbProps) {
  const parts = breadcrumb(path);
  const collapsed = collapseBreadcrumb(parts, narrow);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const [ellipsisOpen, setEllipsisOpen] = useState(false);
  const [ellipsisAnchor, setEllipsisAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [ellipsisPos, setEllipsisPos] = useState<{ left: number; top: number }>(
    { left: 0, top: 0 },
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const ellipsisMenuRef = useRef<HTMLDivElement | null>(null);
  const ellipsisBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setEditing(false);
    setMenuAnchor(null);
    setEllipsisOpen(false);
    setEllipsisAnchor(null);
  }, [path, narrow]);

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editing]);

  useLayoutEffect(() => {
    if (narrow || !menuAnchor || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setMenuPos({
      left: Math.min(Math.max(pad, menuAnchor.x), maxLeft),
      top: Math.min(Math.max(pad, menuAnchor.y), maxTop),
    });
  }, [narrow, menuAnchor]);

  useLayoutEffect(() => {
    if (narrow || !ellipsisOpen || !ellipsisAnchor || !ellipsisMenuRef.current)
      return;
    const rect = ellipsisMenuRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setEllipsisPos({
      left: Math.min(Math.max(pad, ellipsisAnchor.x), maxLeft),
      top: Math.min(Math.max(pad, ellipsisAnchor.y), maxTop),
    });
  }, [narrow, ellipsisOpen, ellipsisAnchor, collapsed.hidden.length]);

  useEffect(() => {
    if (!menuAnchor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMenuAnchor(null);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuAnchor(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [menuAnchor]);

  useEffect(() => {
    if (!ellipsisOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setEllipsisOpen(false);
        setEllipsisAnchor(null);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (narrow) return;
      const target = e.target as Node;
      if (
        ellipsisMenuRef.current?.contains(target) ||
        ellipsisBtnRef.current?.contains(target)
      ) {
        return;
      }
      setEllipsisOpen(false);
      setEllipsisAnchor(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [ellipsisOpen, narrow]);

  const closeEllipsisMenu = () => {
    setEllipsisOpen(false);
    setEllipsisAnchor(null);
  };

  const enterEditMode = () => {
    if (narrow) return;
    setMenuAnchor(null);
    closeEllipsisMenu();
    setDraft(formatDisplayPath(path));
    setEditing(true);
  };

  const handleToggleEllipsis = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setMenuAnchor(null);
    if (ellipsisOpen) {
      closeEllipsisMenu();
      return;
    }
    if (narrow) {
      setEllipsisAnchor(null);
      setEllipsisOpen(true);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const anchor = { x: rect.left, y: rect.bottom + 4 };
    setEllipsisPos({ left: anchor.x, top: anchor.y });
    setEllipsisAnchor(anchor);
    setEllipsisOpen(true);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const matched = resolveBreadcrumbPath(tree, draft);
      if (matched !== null) {
        setEditing(false);
        onOpenPage(matched);
      } else {
        onNotice?.("No page matches that path.");
        const input = inputRef.current;
        if (input) {
          input.focus();
          input.select();
        }
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  };

  const currentIconNode = onOpenIconPicker ? (
    <button
      type="button"
      className="breadcrumb-icon-btn"
      aria-label={currentIcon ? "Change page icon" : "Add page icon"}
      title={currentIcon ? "Change icon" : "Add icon"}
      onClick={(e) => {
        if (narrow) {
          onOpenIconPicker(null);
        } else {
          const rect = e.currentTarget.getBoundingClientRect();
          onOpenIconPicker({ x: rect.left, y: rect.bottom + 4 });
        }
      }}
    >
      <PageIcon icon={currentIcon} size={16} showDefault={true} />
    </button>
  ) : (
    <PageIcon icon={currentIcon} size={16} showDefault={true} />
  );

  const ellipsisItems = collapsed.hidden.map((part) => (
    <button
      key={part.path}
      type="button"
      className={
        narrow
          ? "sheet-item breadcrumb-ellipsis-item"
          : "row-menu-item breadcrumb-ellipsis-item"
      }
      role="menuitem"
      title={part.path}
      onClick={() => {
        closeEllipsisMenu();
        onOpenPage(part.path);
      }}
    >
      <PageIcon
        icon={pageIcons?.[part.path] ?? null}
        size={14}
        showDefault={true}
      />
      <span className="breadcrumb-ellipsis-label">{part.name}</span>
    </button>
  ));

  return (
    <header className="page-header">
      {narrow && (
        <button
          type="button"
          className="back-button"
          aria-label="Back to pages"
          onClick={onBack}
        >
          ‹
        </button>
      )}
      {!narrow && leftSlot}
      <nav
        className={`breadcrumb${editing ? " is-editing" : ""}`}
        aria-label="Breadcrumb"
        onClick={(e) => {
          if (narrow || editing) return;
          const target = e.target as HTMLElement;
          if (
            target === e.currentTarget ||
            target.classList.contains("breadcrumb-spacer")
          ) {
            enterEditMode();
          }
        }}
        onContextMenu={(e) => {
          if (narrow || editing) return;
          e.preventDefault();
          e.stopPropagation();
          closeEllipsisMenu();
          setMenuPos({ left: e.clientX, top: e.clientY });
          setMenuAnchor({ x: e.clientX, y: e.clientY });
        }}
      >
        {!narrow && editing ? (
          <input
            ref={inputRef}
            type="text"
            className="breadcrumb-path-input"
            aria-label="Page path"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleInputKeyDown}
            onBlur={() => setEditing(false)}
          />
        ) : (
          <>
            {collapsed.leading.map((part, idx) => (
              <Fragment key={part.path}>
                {idx > 0 && (
                  <span className="breadcrumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                <button
                  type="button"
                  className="breadcrumb-part"
                  title={part.name}
                  onClick={() => onOpenPage(part.path)}
                >
                  {part.name}
                </button>
              </Fragment>
            ))}
            {collapsed.leading.length > 0 &&
              (collapsed.hidden.length > 0 ||
                collapsed.trailing.length > 0) && (
                <span className="breadcrumb-sep" aria-hidden="true">
                  ›
                </span>
              )}
            {collapsed.hidden.length > 0 && (
              <>
                <button
                  ref={ellipsisBtnRef}
                  type="button"
                  className="breadcrumb-part breadcrumb-ellipsis"
                  aria-label="Show parent pages"
                  aria-haspopup="menu"
                  aria-expanded={ellipsisOpen}
                  title="Show parent pages"
                  onClick={handleToggleEllipsis}
                >
                  …
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">
                  ›
                </span>
              </>
            )}
            {collapsed.trailing.map((part, idx) => {
              const isLast = idx === collapsed.trailing.length - 1;
              return (
                <Fragment key={part.path}>
                  {idx > 0 && (
                    <span className="breadcrumb-sep" aria-hidden="true">
                      ›
                    </span>
                  )}
                  {isLast ? (
                    <span className="breadcrumb-current" title={part.name}>
                      {currentIconNode}
                      <span className="breadcrumb-current-name">
                        {part.name}
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="breadcrumb-part"
                      title={part.name}
                      onClick={() => onOpenPage(part.path)}
                    >
                      {part.name}
                    </button>
                  )}
                </Fragment>
              );
            })}
            {!narrow && (
              <>
                <button
                  type="button"
                  className="breadcrumb-edit-btn"
                  aria-label="Edit or copy path"
                  title="Edit or copy path"
                  onClick={(e) => {
                    e.stopPropagation();
                    enterEditMode();
                  }}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M10.7 2.8l2.5 2.5-7.4 7.4-3.1.6.6-3.1 7.4-7.4z" />
                    <path d="M9.1 4.4l2.5 2.5" />
                  </svg>
                </button>
                <span className="breadcrumb-spacer" aria-hidden="true" />
              </>
            )}
          </>
        )}
      </nav>
      {!narrow && rightSlot}
      {narrow && onOpenMenu && (
        <button
          type="button"
          className="page-menu-button"
          aria-label="Page actions"
          onClick={onOpenMenu}
        >
          ⋯
        </button>
      )}
      {ellipsisOpen &&
        collapsed.hidden.length > 0 &&
        (narrow ? (
          <div
            className="modal-backdrop sheet-backdrop"
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) {
                closeEllipsisMenu();
              }
            }}
          >
            <div
              className="bottom-sheet"
              role="menu"
              aria-label="Parent pages"
            >
              {ellipsisItems}
            </div>
          </div>
        ) : (
          <div
            ref={ellipsisMenuRef}
            className="row-menu breadcrumb-ellipsis-menu"
            role="menu"
            aria-label="Parent pages"
            style={{
              left: `${ellipsisPos.left}px`,
              top: `${ellipsisPos.top}px`,
            }}
          >
            {ellipsisItems}
          </div>
        ))}
      {!narrow && menuAnchor && (
        <div
          ref={menuRef}
          className="row-menu breadcrumb-menu"
          role="menu"
          aria-label="Path actions"
          style={{ left: `${menuPos.left}px`, top: `${menuPos.top}px` }}
        >
          <button
            type="button"
            className="row-menu-item"
            role="menuitem"
            onClick={() => {
              setMenuAnchor(null);
              onCopyPath?.(formatDisplayPath(path));
            }}
          >
            Copy path
          </button>
          <button
            type="button"
            className="row-menu-item"
            role="menuitem"
            onClick={() => {
              setMenuAnchor(null);
              onCopyLink?.(path);
            }}
          >
            Copy link
          </button>
          {onCopyWebLink && (
            <button
              type="button"
              className="row-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuAnchor(null);
                onCopyWebLink(path);
              }}
            >
              Copy web link
            </button>
          )}
          <button
            type="button"
            className="row-menu-item"
            role="menuitem"
            onClick={() => enterEditMode()}
          >
            Edit path…
          </button>
        </div>
      )}
    </header>
  );
}
