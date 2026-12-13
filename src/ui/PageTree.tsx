import { Fragment, useEffect, useRef, useState } from "react";
import type { Account } from "../core/account";
import { APP_NAME } from "../core/app";
import type { TreeNode } from "../core/pages";
import type { StoredDeviceEntry } from "../core/second-device";
import { statusLabel, type SyncStatus } from "../core/sync-status";
import { type NavKey, visibleRows } from "../core/tree-view";
import { NameBox } from "./NameBox";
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
  onToggleExpand: (path: string) => void;
  onOpenPage: (path: string) => void;
  onSelectPath: (path: string | null) => void;
  onNavigate: (key: NavKey) => void;
  onNewTopLevel: () => void;
  onOpenSwitcher: () => void;
  onOpenRowMenu: (path: string, anchor: { x: number; y: number } | null) => void;
  onStartRename: (path: string) => void;
  onStartDelete: (path: string) => void;
  onSubmitInlineEdit: (value: string) => Promise<void>;
  onCancelInlineEdit: () => void;
  onClearInlineError: () => void;
  onOpenTrash: () => void;
  account: Account | null;
  devices?: StoredDeviceEntry[];
  onOpenAppMenu?: () => void;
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
  onToggleExpand,
  onOpenPage,
  onSelectPath,
  onNavigate,
  onNewTopLevel,
  onOpenSwitcher,
  onOpenRowMenu,
  onStartRename,
  onStartDelete,
  onSubmitInlineEdit,
  onCancelInlineEdit,
  onClearInlineError,
  onOpenTrash,
  account,
  devices = [],
  onOpenAppMenu,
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
    y: number;
  } | null>(null);
  const [statusPopupOpen, setStatusPopupOpen] = useState(false);
  const [statusPopupAnchor, setStatusPopupAnchor] = useState<{
    left: number;
    top: number;
    bottom: number;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const rows = visibleRows(tree, expanded);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => {
    return () => clearLongPress();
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

  const syncStatusButton = (
    <button
      type="button"
      className={`sync-status-btn${narrow ? " is-narrow" : ""}`}
      aria-haspopup="dialog"
      aria-expanded={statusPopupOpen}
      title={statusLabel(syncStatus)}
      onClick={handleToggleStatusPopup}
    >
      <span className={dotClassFor(syncStatus)} aria-hidden="true" />
      <span className="sync-status-label">{statusLabel(syncStatus)}</span>
    </button>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">{APP_NAME}</span>
        <div className="sidebar-header-actions">
          {narrow && (
            <button
              type="button"
              className="sidebar-search-button"
              aria-label="Go to page"
              onClick={onOpenSwitcher}
            >
              <svg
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
            </button>
          )}
          <button
            type="button"
            className="sidebar-add-button"
            aria-label="New page"
            title="New page (Alt+N)"
            onClick={onNewTopLevel}
          >
            +
          </button>
          <button
            ref={appMenuBtnRef}
            type="button"
            className="sidebar-menu-button"
            aria-label="App menu"
            aria-haspopup="menu"
            aria-expanded={appMenuOpen}
            title="App menu"
            onClick={(e) => {
              if (appMenuOpen) {
                setAppMenuOpen(false);
              } else {
                const rect = e.currentTarget.getBoundingClientRect();
                setAppMenuAnchor({ x: rect.left, y: rect.bottom + 4 });
                onOpenAppMenu?.();
                setAppMenuOpen(true);
              }
            }}
          >
            ⋯
          </button>
        </div>
      </div>
      {narrow && <div className="sidebar-header-status">{syncStatusButton}</div>}
      {appMenuOpen && appMenuAnchor && (
        <div
          ref={appMenuRef}
          className="row-menu app-menu"
          role="menu"
          aria-label="App menu"
          style={{
            left: `${Math.max(8, Math.min(appMenuAnchor.x, window.innerWidth - 260))}px`,
            top: `${appMenuAnchor.y}px`,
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
          ) : (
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
          <div className="tree-message">No pages yet</div>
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

            const className = [
              "tree-row",
              isOpen ? "is-open" : "",
              isKeyboardSelected ? "is-selected" : "",
              isSelected ? "has-selection" : "",
              isMenuOpen ? "is-menu-open" : "",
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
                    style={{
                      paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--indent))`,
                    }}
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
      </div>
      <div className={`sidebar-footer${narrow ? " is-narrow" : ""}`}>
        <button
          type="button"
          className={`trash-nav-row${trashOpen ? " is-open" : ""}`}
          onClick={onOpenTrash}
        >
          <span className="trash-nav-label">Trash</span>
          {trashCount > 0 && (
            <span className="trash-nav-count">{trashCount}</span>
          )}
        </button>
        {!narrow && syncStatusButton}
      </div>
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
