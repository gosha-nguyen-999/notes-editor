import { Fragment, useEffect, useRef, useState } from "react";
import type { Account } from "../core/account";
import { APP_NAME } from "../core/app";
import { clampSidebarWidth, DEFAULT_SIDEBAR_WIDTH } from "../core/device-state";
import {
  DEFAULT_FAVORITES_SHOWN,
  flattenSectionTree,
  type SectionTreeRow,
} from "../core/favorites";
import { canDropPage } from "../core/move-targets";
import type { TreeNode } from "../core/pages";
import type { StoredDeviceEntry } from "../core/second-device";
import { statusLabel, type SyncStatus } from "../core/sync-status";
import { type NavKey, visibleRows } from "../core/tree-view";
import { NameBox } from "./NameBox";
import { PageIcon } from "./PageIcon";
import { dotClassFor, SyncStatusPopup } from "./SyncStatusPopup";

const NAV_KEYS = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;
const AUTO_EXPAND_HOVER_MS = 600;

export const PAGE_DRAG_MIME = "application/x-notes-editor-page";

function formatDeviceSyncDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = String(d.getFullYear()).padStart(4, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export type InlineNameEdit =
  | { mode: "create"; parent: string }
  | { mode: "rename"; path: string; currentName: string };

interface PageTreeProps {
  tree: TreeNode[];
  expanded: ReadonlySet<string>;
  openPath: string | null;
  selectedPath: string | null;
  narrow: boolean;
  error: string | null;
  inlineEdit: InlineNameEdit | null;
  inlineError: string | null;
  menuTargetPath: string | null;
  trashCount: number;
  trashOpen: boolean;
  favoritePaths: string[];
  recentPaths: string[];
  pageIcons?: Readonly<Record<string, string>>;
  onOpenIconPicker?: (path: string, anchor: { x: number; y: number } | null) => void;
  onRemoveRecent?: (path: string) => void;
  onClearRecent?: () => void;
  sidebarWidth?: number;
  onSidebarWidthChange?: (width: number | null) => void;
  onOpenSearch: () => void;
  onOpenShortcuts?: () => void;
  onToggleExpand: (path: string) => void;
  onOpenPage: (path: string) => void;
  onSelectPath: (path: string | null) => void;
  onNavigate: (key: NavKey) => void;
  onNewTopLevel: () => void;
  onOpenSwitcher: () => void;
  onOpenRowMenu: (path: string, anchor: { x: number; y: number } | null) => void;
  onMovePage?: (sourcePath: string, targetParentPath: string) => void | Promise<void>;
  onStartRename: (path: string) => void;
  onStartDelete: (path: string) => void;
  onSubmitInlineEdit: (value: string) => Promise<void>;
  onCancelInlineEdit: () => void;
  onClearInlineError: () => void;
  onOpenTrash: () => void;
  account: Account | null;
  devices?: StoredDeviceEntry[];
  onOpenAppMenu?: () => void;
  onConnectGoogle?: () => void;
  onConnectGitHub: () => void;
  onUpdateToken: () => void;
  onResetSyncData: () => void;
  onSignOut: () => void;
  onOpenNotesFolder?: () => void;
  onImportFromNotion?: () => void;
  onFillSampleNotes?: () => void;
  canFillSampleNotes?: boolean;
  conflictPaths?: ReadonlySet<string>;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  conflictCount: number;
  syncLogCount: number;
  remindersOff?: boolean;
  folderChangedPaused?: boolean;
  onSyncNow: () => void;
  onShowConflicts: () => void;
  onOpenSyncLog: () => void;
  onOpenNotificationSettings?: () => void;
  onSetupSyncForFolder?: () => void;
}

export function PageTree({
  tree,
  expanded,
  openPath,
  selectedPath,
  narrow,
  error,
  inlineEdit,
  inlineError,
  menuTargetPath,
  trashCount,
  trashOpen,
  favoritePaths,
  recentPaths,
  pageIcons,
  onOpenIconPicker,
  onRemoveRecent,
  onClearRecent,
  sidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  onSidebarWidthChange,
  onOpenSearch,
  onOpenShortcuts,
  onToggleExpand,
  onOpenPage,
  onSelectPath,
  onNavigate,
  onNewTopLevel,
  onOpenSwitcher,
  onOpenRowMenu,
  onMovePage,
  onStartRename,
  onStartDelete,
  onSubmitInlineEdit,
  onCancelInlineEdit,
  onClearInlineError,
  onOpenTrash,
  account,
  devices = [],
  onOpenAppMenu,
  onConnectGoogle,
  onConnectGitHub,
  onUpdateToken,
  onResetSyncData,
  onSignOut,
  onOpenNotesFolder,
  onImportFromNotion,
  onFillSampleNotes,
  canFillSampleNotes = false,
  conflictPaths,
  syncStatus,
  lastSyncedAt,
  conflictCount,
  syncLogCount,
  remindersOff = false,
  folderChangedPaused = false,
  onSyncNow,
  onShowConflicts,
  onOpenSyncLog,
  onOpenNotificationSettings,
  onSetupSyncForFolder,
}: PageTreeProps) {
  const treeRef = useRef<HTMLDivElement | null>(null);
  const appMenuRef = useRef<HTMLDivElement | null>(null);
  const appMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [appMenuAnchor, setAppMenuAnchor] = useState<{
    x: number;
    top: number;
  } | null>(null);
  const [favoritesExpanded, setFavoritesExpanded] = useState(true);
  const [showAllFavorites, setShowAllFavorites] = useState(false);
  const [favExpandedKeys, setFavExpandedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [recentExpanded, setRecentExpanded] = useState(true);
  const [recentExpandedKeys, setRecentExpandedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragStateRef = useRef<{ startX: number; startWidth: number; currentWidth: number } | null>(null);
  const [statusPopupOpen, setStatusPopupOpen] = useState(false);
  const [statusPopupAnchor, setStatusPopupAnchor] = useState<{
    left: number;
    top: number;
    bottom: number;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const draggingPathRef = useRef<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const expandHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expandHoverPathRef = useRef<string | null>(null);

  const rows = visibleRows(tree, expanded);
  const canDragRow = !narrow && Boolean(onMovePage) && inlineEdit === null;
  const canDropAtRoot =
    draggingPath !== null && canDropPage(draggingPath, "");

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const clearExpandHoverTimer = () => {
    if (expandHoverTimerRef.current !== null) {
      clearTimeout(expandHoverTimerRef.current);
      expandHoverTimerRef.current = null;
    }
    expandHoverPathRef.current = null;
  };

  const resetDragState = () => {
    clearExpandHoverTimer();
    draggingPathRef.current = null;
    setDraggingPath(null);
    setDropTargetKey(null);
  };

  const handleRowDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    path: string,
  ) => {
    if (!canDragRow) return;
    clearExpandHoverTimer();
    draggingPathRef.current = path;
    setDraggingPath(path);
    setDropTargetKey(null);
    e.dataTransfer.setData(PAGE_DRAG_MIME, path);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleRowDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    targetPath: string,
    targetKey: string,
    canAutoExpand: boolean,
  ) => {
    const source = draggingPathRef.current;
    if (!source) return;
    if (canDropPage(source, targetPath)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDropTargetKey((prev) => (prev === targetKey ? prev : targetKey));
      if (canAutoExpand) {
        if (expandHoverPathRef.current !== targetPath) {
          clearExpandHoverTimer();
          expandHoverPathRef.current = targetPath;
          expandHoverTimerRef.current = setTimeout(() => {
            expandHoverTimerRef.current = null;
            expandHoverPathRef.current = null;
            onToggleExpand(targetPath);
          }, AUTO_EXPAND_HOVER_MS);
        }
      } else if (expandHoverPathRef.current !== null) {
        clearExpandHoverTimer();
      }
    } else {
      if (expandHoverPathRef.current === targetPath) {
        clearExpandHoverTimer();
      }
      setDropTargetKey((prev) => (prev === targetKey ? null : prev));
    }
  };

  const handleRowDragLeave = (
    e: React.DragEvent<HTMLDivElement>,
    targetPath: string,
    targetKey: string,
  ) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (expandHoverPathRef.current === targetPath) {
      clearExpandHoverTimer();
    }
    setDropTargetKey((prev) => (prev === targetKey ? null : prev));
  };

  const handleRootDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    targetKey: string,
  ) => {
    const source = draggingPathRef.current;
    if (!source || !canDropPage(source, "")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    clearExpandHoverTimer();
    setDropTargetKey((prev) => (prev === targetKey ? prev : targetKey));
  };

  const handleRootDragLeave = (
    e: React.DragEvent<HTMLDivElement>,
    targetKey: string,
  ) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropTargetKey((prev) => (prev === targetKey ? null : prev));
  };

  const handleDropOnTarget = (
    e: React.DragEvent<HTMLDivElement>,
    targetParentPath: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const source =
      draggingPathRef.current || e.dataTransfer.getData(PAGE_DRAG_MIME);
    resetDragState();
    if (source && canDropPage(source, targetParentPath)) {
      void onMovePage?.(source, targetParentPath);
    }
  };

  useEffect(() => {
    return () => {
      clearLongPress();
      clearExpandHoverTimer();
    };
  }, []);

  useEffect(() => {
    if (!appMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        appMenuRef.current?.contains(e.target as Node) ||
        appMenuBtnRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setAppMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAppMenuOpen(false);
        appMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [appMenuOpen]);

  useEffect(() => {
    if (!selectedPath || !treeRef.current) return;
    const el = treeRef.current.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(selectedPath)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedPath]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (inlineEdit !== null || e.target instanceof HTMLInputElement) {
      return;
    }
    if (NAV_KEYS.has(e.key)) {
      e.preventDefault();
      onNavigate(e.key as NavKey);
      return;
    }
    if (e.key === "Enter" && selectedPath !== null) {
      e.preventDefault();
      onOpenPage(selectedPath);
      return;
    }
    if (e.key === "F2" && selectedPath !== null) {
      e.preventDefault();
      onStartRename(selectedPath);
      return;
    }
    if (e.key === "Delete" && selectedPath !== null) {
      e.preventDefault();
      onStartDelete(selectedPath);
    }
  };

  const showTopCreate =
    !narrow && inlineEdit?.mode === "create" && inlineEdit.parent === "";

  const handleToggleStatusPopup = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (statusPopupOpen) {
      setStatusPopupOpen(false);
      return;
    }
    setAppMenuOpen(false);
    const rect = e.currentTarget.getBoundingClientRect();
    setStatusPopupAnchor({
      left: rect.left,
      top: rect.top,
      bottom: rect.bottom,
    });
    setStatusPopupOpen(true);
  };

  const syncStatusText =
    account?.mode === "demo" && syncStatus.kind === "not-connected"
      ? "Demo mode"
      : statusLabel(syncStatus);

  const renderSyncSpinner = (size: number) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="sync-status-spinner sync-spin"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  );

  const syncStatusButton = (
    <button
      type="button"
      className={`sync-status-btn${narrow ? " is-narrow" : ""}`}
      aria-haspopup="dialog"
      aria-expanded={statusPopupOpen}
      title={syncStatusText}
      onClick={handleToggleStatusPopup}
    >
      {syncStatus.kind === "syncing" ? (
        renderSyncSpinner(13)
      ) : (
        <span className={dotClassFor(syncStatus)} aria-hidden="true" />
      )}
      <span className="sync-status-label">{syncStatusText}</span>
    </button>
  );

  const effectiveWidth = dragWidth ?? sidebarWidth;
  const displayedFavoriteRoots = showAllFavorites
    ? favoritePaths
    : favoritePaths.slice(0, DEFAULT_FAVORITES_SHOWN);
  const favoriteRows = flattenSectionTree(
    displayedFavoriteRoots,
    tree,
    favExpandedKeys,
  );
  const recentRows = flattenSectionTree(recentPaths, tree, recentExpandedKeys);
  const extraFavoritesCount = Math.max(
    0,
    favoritePaths.length - DEFAULT_FAVORITES_SHOWN,
  );

  const toggleSectionKey = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    key: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderRowIcon = (path: string, name: string) => {
    const icon = pageIcons?.[path] ?? null;
    if (!narrow && onOpenIconPicker) {
      return (
        <button
          type="button"
          className="tree-row-icon-btn"
          tabIndex={-1}
          aria-label={icon ? `Change icon for ${name}` : `Add icon for ${name}`}
          title={icon ? "Change icon" : "Add icon"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            onOpenIconPicker(path, { x: rect.left, y: rect.bottom + 4 });
          }}
        >
          <PageIcon icon={icon} showDefault={true} />
        </button>
      );
    }
    return (
      <span className="tree-row-icon-static" aria-hidden="true">
        <PageIcon icon={icon} showDefault={true} />
      </span>
    );
  };

  const renderSectionRow = (
    row: SectionTreeRow,
    options: {
      showStar: boolean;
      onToggleKey: (key: string) => void;
      onRemove?: (path: string) => void;
    },
  ) => {
    const isOpen = !trashOpen && row.path === openPath;
    const isMenuOpen = row.path === menuTargetPath;
    const targetKey = `section:${row.key}`;
    const isDragging = draggingPath === row.path;
    const isDropTarget = dropTargetKey === targetKey;
    const rowClass = [
      "tree-row",
      "sidebar-section-row",
      row.disambiguator ? "has-disambiguator" : "",
      isOpen ? "is-open" : "",
      isMenuOpen ? "is-menu-open" : "",
      isDragging ? "is-dragging" : "",
      isDropTarget ? "is-drop-target" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div
        key={row.key}
        role="treeitem"
        aria-level={row.depth + 1}
        aria-expanded={row.hasChildren ? row.expanded : undefined}
        aria-selected={isOpen}
        className={rowClass}
        title={row.path}
        draggable={canDragRow}
        style={{
          paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--indent))`,
        }}
        onDragStart={(e) => handleRowDragStart(e, row.path)}
        onDragOver={(e) => handleRowDragOver(e, row.path, targetKey, false)}
        onDragLeave={(e) => handleRowDragLeave(e, row.path, targetKey)}
        onDrop={(e) => handleDropOnTarget(e, row.path)}
        onDragEnd={resetDragState}
        onClick={() => {
          onSelectPath(row.path);
          onOpenPage(row.path);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!narrow) {
            onSelectPath(row.path);
            onOpenRowMenu(row.path, { x: e.clientX, y: e.clientY });
          }
        }}
      >
        {row.hasChildren ? (
          <button
            type="button"
            className="tree-arrow"
            tabIndex={-1}
            aria-label={row.expanded ? "Collapse" : "Expand"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              options.onToggleKey(row.key);
            }}
          >
            {row.expanded ? "▾" : "▸"}
          </button>
        ) : (
          <span className="tree-arrow-spacer" aria-hidden="true" />
        )}
        {options.showStar && row.depth === 0 && (
          <span className="sidebar-quick-star" aria-hidden="true">
            ★
          </span>
        )}
        {renderRowIcon(row.path, row.name)}
        <span className="tree-label tree-row-name">{row.name}</span>
        {row.disambiguator && (
          <span className="sidebar-row-disambiguator tree-row-disambiguator">
            {row.disambiguator}
          </span>
        )}
        {!narrow && (
          <span className="sidebar-section-row-actions">
            {options.onRemove && row.depth === 0 && (
              <button
                type="button"
                className="tree-row-menu-btn sidebar-recent-remove-btn"
                tabIndex={-1}
                aria-label={`Remove ${row.name} from recent`}
                title="Remove from recent"
                onClick={(e) => {
                  e.stopPropagation();
                  options.onRemove!(row.path);
                }}
              >
                ×
              </button>
            )}
            <button
              type="button"
              className="tree-row-menu-btn"
              tabIndex={-1}
              aria-label={`Actions for ${row.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPath(row.path);
                const rect = e.currentTarget.getBoundingClientRect();
                onOpenRowMenu(row.path, {
                  x: rect.left,
                  y: rect.bottom + 2,
                });
              }}
            >
              ⋯
            </button>
          </span>
        )}
      </div>
    );
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (narrow || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      startX: e.clientX,
      startWidth: effectiveWidth,
      currentWidth: effectiveWidth,
    };
    setDragWidth(effectiveWidth);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const next = clampSidebarWidth(drag.startWidth + (e.clientX - drag.startX));
    drag.currentWidth = next;
    setDragWidth(next);
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalWidth = drag.currentWidth;
    setDragWidth(null);
    onSidebarWidthChange?.(finalWidth);
  };

  const handleResizeDoubleClick = () => {
    if (narrow) return;
    dragStateRef.current = null;
    setDragWidth(null);
    onSidebarWidthChange?.(null);
  };

  // Silence unused prop warning while keeping backwards-compatible signature
  void onOpenSwitcher;

  return (
    <aside
      className={`sidebar${dragWidth !== null ? " is-resizing" : ""}`}
      style={!narrow ? { width: `${effectiveWidth}px` } : undefined}
    >
      <div className="sidebar-header">
        <span className="sidebar-title">{APP_NAME}</span>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className="sidebar-add-button"
            aria-label="New page"
            title="New page (Alt+N)"
            onClick={onNewTopLevel}
          >
            +
          </button>
        </div>
      </div>
      {narrow && <div className="sidebar-header-status">{syncStatusButton}</div>}
      <div className="sidebar-search-wrap">
        <button
          type="button"
          className={`sidebar-search-trigger${narrow ? " is-narrow" : ""}`}
          aria-label="Search all pages"
          title={narrow ? "Search" : "Search (Ctrl+Shift+F)"}
          onClick={onOpenSearch}
        >
          <svg
            width="14"
            height="14"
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
          <span className="sidebar-search-trigger-label">Search</span>
          {!narrow && (
            <span className="sidebar-search-hint">Ctrl+Shift+F</span>
          )}
        </button>
      </div>
      {appMenuOpen && appMenuAnchor && (
        <div
          ref={appMenuRef}
          className="row-menu app-menu"
          role="menu"
          aria-label="Settings menu"
          style={{
            left: `${Math.max(8, Math.min(appMenuAnchor.x, window.innerWidth - 260))}px`,
            bottom: `${Math.max(8, window.innerHeight - appMenuAnchor.top + 6)}px`,
          }}
        >
          {account?.mode === "github" ? (
            <>
              <div className="app-menu-summary">
                {account.owner}/{account.repo} · {account.branch} ·{" "}
                {account.deviceName}
              </div>
              {devices.length > 0 && (
                <>
                  <div className="app-menu-divider" role="separator" />
                  <div className="app-menu-section-label">Devices</div>
                  <div
                    className="app-menu-devices"
                    role="group"
                    aria-label="Devices"
                  >
                    {devices.map(({ id, entry }) => {
                      const isThis = account.deviceId === id;
                      const plat =
                        entry.platform === "windows" ? "Windows" : "Android";
                      const date = formatDeviceSyncDate(entry.lastSync);
                      return (
                        <div key={id} className="app-menu-device">
                          <div className="app-menu-device-name">
                            {entry.name}
                            {isThis && (
                              <span className="app-menu-device-this">
                                {" "}
                                (this device)
                              </span>
                            )}
                          </div>
                          <div className="app-menu-device-meta">
                            {plat}
                            {date ? ` · ${date}` : ""}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onUpdateToken();
                }}
              >
                Update token…
              </button>
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onResetSyncData();
                }}
              >
                Reset sync data…
              </button>
              <button
                type="button"
                role="menuitem"
                className="row-menu-item is-danger"
                onClick={() => {
                  setAppMenuOpen(false);
                  onSignOut();
                }}
              >
                Sign out / clear token
              </button>
            </>
          ) : account?.mode === "google" ? (
            <>
              <div className="app-menu-summary">
                Google Drive · {account.email}
                <div className="app-menu-device-meta">
                  {account.rootFolderName} · {account.deviceName}
                </div>
              </div>
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onResetSyncData();
                }}
              >
                Reset sync data…
              </button>
              <button
                type="button"
                role="menuitem"
                className="row-menu-item is-danger"
                onClick={() => {
                  setAppMenuOpen(false);
                  onSignOut();
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              {onConnectGoogle && (
                <button
                  type="button"
                  role="menuitem"
                  className="row-menu-item"
                  onClick={() => {
                    setAppMenuOpen(false);
                    onConnectGoogle();
                  }}
                >
                  Connect Google Drive…
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onConnectGitHub();
                }}
              >
                Connect GitHub…
              </button>
            </>
          )}
          {onOpenNotesFolder && (
            <>
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onOpenNotesFolder();
                }}
              >
                Notes folder…
              </button>
            </>
          )}
          {onImportFromNotion && (
            <>
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onImportFromNotion();
                }}
              >
                Import from Notion…
              </button>
            </>
          )}
          {onOpenShortcuts && (
            <>
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  onOpenShortcuts();
                }}
              >
                Keyboard shortcuts…
              </button>
            </>
          )}
          {import.meta.env.DEV && onFillSampleNotes && (
            <>
              <div className="app-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="row-menu-item"
                disabled={!canFillSampleNotes}
                title={
                  canFillSampleNotes
                    ? "Fill this empty folder with 450 sample pages"
                    : "Only available on an empty notes folder"
                }
                onClick={() => {
                  setAppMenuOpen(false);
                  onFillSampleNotes();
                }}
              >
                Fill with sample notes
              </button>
            </>
          )}
        </div>
      )}
      <div className="sidebar-scroll">
        {recentRows.length > 0 && (
          <section className="sidebar-section" aria-label="Recent">
            <div className="sidebar-section-header-row">
              <button
                type="button"
                className="sidebar-section-header"
                aria-expanded={recentExpanded}
                onClick={() => setRecentExpanded((v) => !v)}
              >
                <span className="sidebar-section-arrow" aria-hidden="true">
                  {recentExpanded ? "▾" : "▸"}
                </span>
                <span>Recent</span>
              </button>
              {onClearRecent && (
                <button
                  type="button"
                  className="sidebar-section-clear"
                  aria-label="Clear recent pages"
                  onClick={onClearRecent}
                >
                  Clear
                </button>
              )}
            </div>
            {recentExpanded && (
              <div className="sidebar-section-list" role="tree" aria-label="Recent">
                {recentRows.map((row) =>
                  renderSectionRow(row, {
                    showStar: false,
                    onToggleKey: (key) =>
                      toggleSectionKey(setRecentExpandedKeys, key),
                    onRemove: onRemoveRecent,
                  }),
                )}
              </div>
            )}
          </section>
        )}

        {favoritePaths.length > 0 && (
          <section className="sidebar-section" aria-label="Favorites">
            <button
              type="button"
              className="sidebar-section-header"
              aria-expanded={favoritesExpanded}
              onClick={() => setFavoritesExpanded((v) => !v)}
            >
              <span className="sidebar-section-arrow" aria-hidden="true">
                {favoritesExpanded ? "▾" : "▸"}
              </span>
              <span>Favorites</span>
            </button>
            {favoritesExpanded && (
              <div className="sidebar-section-list" role="tree" aria-label="Favorites">
                {favoriteRows.map((row) =>
                  renderSectionRow(row, {
                    showStar: true,
                    onToggleKey: (key) =>
                      toggleSectionKey(setFavExpandedKeys, key),
                  }),
                )}
                {!showAllFavorites && extraFavoritesCount > 0 && (
                  <button
                    type="button"
                    className="sidebar-see-more"
                    onClick={() => setShowAllFavorites(true)}
                  >
                    See more ({extraFavoritesCount})
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        <div
          className={`sidebar-section-label${dropTargetKey === "root:label" ? " is-drop-target" : ""}`}
          onDragOver={(e) => handleRootDragOver(e, "root:label")}
          onDragLeave={(e) => handleRootDragLeave(e, "root:label")}
          onDrop={(e) => handleDropOnTarget(e, "")}
        >
          Pages
        </div>
        <div
          ref={treeRef}
          className="tree-list"
          role="tree"
          aria-label="Pages"
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
        {showTopCreate && (
          <NameBox
            key="create-root"
            initialValue=""
            selectAll={false}
            depth={0}
            error={inlineError}
            onClearError={onClearInlineError}
            onSubmit={onSubmitInlineEdit}
            onCancel={onCancelInlineEdit}
          />
        )}
        {error ? (
          <div className="tree-message tree-error">{error}</div>
        ) : rows.length === 0 && !showTopCreate ? (
          syncStatus.kind === "syncing" ? (
            <div
              className="tree-message tree-syncing-msg"
              role="status"
              aria-live="polite"
            >
              {renderSyncSpinner(13)}
              <span>Syncing your notes…</span>
            </div>
          ) : (
            <div className="tree-message">No pages yet</div>
          )
        ) : (
          rows.map((row) => {
            const isOpen = !trashOpen && row.path === openPath;
            const isSelected = row.path === selectedPath;
            const isKeyboardSelected = isSelected && !isOpen;
            const isMenuOpen = row.path === menuTargetPath;
            const isRenaming =
              !narrow &&
              inlineEdit?.mode === "rename" &&
              inlineEdit.path === row.path;
            const isCreatingChild =
              !narrow &&
              inlineEdit?.mode === "create" &&
              inlineEdit.parent === row.path;

            const arrowSlot = row.hasChildren ? (
              <button
                type="button"
                className="tree-arrow"
                tabIndex={-1}
                aria-label={row.expanded ? "Collapse" : "Expand"}
                onPointerDown={(e) => e.stopPropagation()}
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
            );

            const targetKey = `tree:${row.path}`;
            const isDragging = draggingPath === row.path;
            const isDropTarget = dropTargetKey === targetKey;
            const className = [
              "tree-row",
              isOpen ? "is-open" : "",
              isKeyboardSelected ? "is-selected" : "",
              isSelected ? "has-selection" : "",
              isMenuOpen ? "is-menu-open" : "",
              isDragging ? "is-dragging" : "",
              isDropTarget ? "is-drop-target" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <Fragment key={row.path}>
                {isRenaming ? (
                  <NameBox
                    key={`rename-${row.path}`}
                    initialValue={row.name}
                    selectAll={true}
                    depth={row.depth}
                    leadingSlot={arrowSlot}
                    error={inlineError}
                    onClearError={onClearInlineError}
                    onSubmit={onSubmitInlineEdit}
                    onCancel={onCancelInlineEdit}
                  />
                ) : (
                  <div
                    data-path={row.path}
                    role="treeitem"
                    aria-level={row.depth + 1}
                    aria-expanded={row.hasChildren ? row.expanded : undefined}
                    aria-selected={isOpen || isSelected}
                    className={className}
                    draggable={canDragRow}
                    style={{
                      paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--indent))`,
                    }}
                    onDragStart={(e) => handleRowDragStart(e, row.path)}
                    onDragOver={(e) =>
                      handleRowDragOver(
                        e,
                        row.path,
                        targetKey,
                        row.hasChildren && !row.expanded,
                      )
                    }
                    onDragLeave={(e) =>
                      handleRowDragLeave(e, row.path, targetKey)
                    }
                    onDrop={(e) => handleDropOnTarget(e, row.path)}
                    onDragEnd={resetDragState}
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      treeRef.current?.focus();
                      onSelectPath(row.path);
                      onOpenPage(row.path);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!narrow) {
                        onSelectPath(row.path);
                        onOpenRowMenu(row.path, { x: e.clientX, y: e.clientY });
                      }
                    }}
                    onPointerDown={(e) => {
                      if (!narrow) return;
                      if (e.pointerType === "mouse" && e.button !== 0) return;
                      clearLongPress();
                      longPressTriggeredRef.current = false;
                      longPressOriginRef.current = { x: e.clientX, y: e.clientY };
                      longPressTimerRef.current = setTimeout(() => {
                        longPressTimerRef.current = null;
                        longPressTriggeredRef.current = true;
                        onOpenRowMenu(row.path, null);
                      }, LONG_PRESS_MS);
                    }}
                    onPointerMove={(e) => {
                      if (!longPressOriginRef.current) return;
                      const dx = e.clientX - longPressOriginRef.current.x;
                      const dy = e.clientY - longPressOriginRef.current.y;
                      if (
                        Math.abs(dx) > LONG_PRESS_MOVE_PX ||
                        Math.abs(dy) > LONG_PRESS_MOVE_PX
                      ) {
                        clearLongPress();
                      }
                    }}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                  >
                    {arrowSlot}
                    {renderRowIcon(row.path, row.name)}
                    <span className="tree-label">{row.name}</span>
                    {conflictPaths?.has(row.path) && (
                      <span
                        className="tree-conflict-badge"
                        title="Conflict on this page"
                        aria-label="Conflict"
                      >
                        ⚠
                      </span>
                    )}
                    {!narrow && (
                      <button
                        type="button"
                        className="tree-row-menu-btn"
                        tabIndex={-1}
                        aria-label={`Actions for ${row.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectPath(row.path);
                          const rect = e.currentTarget.getBoundingClientRect();
                          onOpenRowMenu(row.path, {
                            x: rect.left,
                            y: rect.bottom + 2,
                          });
                        }}
                      >
                        ⋯
                      </button>
                    )}
                  </div>
                )}
                {isCreatingChild && (
                  <NameBox
                    key={`create-child-${row.path}`}
                    initialValue=""
                    selectAll={false}
                    depth={row.depth + 1}
                    error={inlineError}
                    onClearError={onClearInlineError}
                    onSubmit={onSubmitInlineEdit}
                    onCancel={onCancelInlineEdit}
                  />
                )}
              </Fragment>
            );
          })
        )}
        {canDropAtRoot && (
          <div
            className={`tree-root-drop-zone${dropTargetKey === "root:zone" ? " is-drop-target" : ""}`}
            onDragOver={(e) => handleRootDragOver(e, "root:zone")}
            onDragLeave={(e) => handleRootDragLeave(e, "root:zone")}
            onDrop={(e) => handleDropOnTarget(e, "")}
          >
            Drop here to move to top level
          </div>
        )}
      </div>
        <div className="sidebar-trash-section">
          <button
            type="button"
            className={`trash-nav-row${trashOpen ? " is-open" : ""}${narrow ? " is-narrow" : ""}`}
            onClick={onOpenTrash}
          >
            <svg
              className="trash-nav-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2.5 4.25h11M6 4.25V2.75a1 1 0 011-1h2a1 1 0 011 1v1.5M4.25 4.25l.6 8.5a1.25 1.25 0 001.25 1.15h3.8a1.25 1.25 0 001.25-1.15l.6-8.5"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="trash-nav-label">Trash</span>
            {trashCount > 0 && (
              <span className="trash-nav-count">{trashCount}</span>
            )}
          </button>
        </div>
      </div>
      <div className={`sidebar-footer${narrow ? " is-narrow" : ""}`}>
        <button
          ref={appMenuBtnRef}
          type="button"
          className="sidebar-settings-btn"
          aria-label="Settings"
          aria-haspopup="menu"
          aria-expanded={appMenuOpen}
          title="Settings"
          onClick={(e) => {
            if (appMenuOpen) {
              setAppMenuOpen(false);
            } else {
              setStatusPopupOpen(false);
              const rect = e.currentTarget.getBoundingClientRect();
              setAppMenuAnchor({ x: rect.left, top: rect.top });
              onOpenAppMenu?.();
              setAppMenuOpen(true);
            }
          }}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="8"
              cy="8"
              r="2.2"
              stroke="currentColor"
              strokeWidth="1.3"
            />
            <path
              d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
          <span>Settings</span>
        </button>
        {!narrow && syncStatusButton}
      </div>
      {!narrow && (
        <div
          className="sidebar-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          title="Drag to resize · Double-click to reset"
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
          onPointerCancel={handleResizePointerUp}
          onDoubleClick={handleResizeDoubleClick}
        />
      )}
      {statusPopupOpen && statusPopupAnchor && (
        <SyncStatusPopup
          status={syncStatus}
          lastSyncedAt={lastSyncedAt}
          conflictCount={conflictCount}
          logCount={syncLogCount}
          remindersOff={remindersOff}
          folderChangedPaused={folderChangedPaused}
          narrow={narrow}
          anchor={statusPopupAnchor}
          onSyncNow={onSyncNow}
          onShowConflicts={onShowConflicts}
          onUpdateToken={onUpdateToken}
          onConnectGitHub={onConnectGitHub}
          onOpenSyncLog={onOpenSyncLog}
          onOpenNotificationSettings={onOpenNotificationSettings}
          onSetupSyncForFolder={onSetupSyncForFolder}
          onClose={() => setStatusPopupOpen(false)}
        />
      )}
    </aside>
  );
}
