import { useEffect, useRef } from "react";
import { statusLabel, type SyncStatus } from "../core/sync-status";

interface SyncStatusPopupProps {
  status: SyncStatus;
  lastSyncedAt: string | null;
  conflictCount: number;
  logCount: number;
  remindersOff?: boolean;
  folderChangedPaused?: boolean;
  narrow: boolean;
  anchor: { left: number; top: number; bottom: number };
  onSyncNow: () => void;
  onShowConflicts: () => void;
  onUpdateToken: () => void;
  onConnectGitHub: () => void;
  onOpenSyncLog: () => void;
  onOpenNotificationSettings?: () => void;
  onSetupSyncForFolder?: () => void;
  onClose: () => void;
}

export function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function dotClassFor(status: SyncStatus): string {
  switch (status.kind) {
    case "synced":
      return "sync-dot is-synced";
    case "syncing":
      return "sync-dot is-syncing";
    case "conflicts":
      return "sync-dot is-conflicts";
    case "error":
      return "sync-dot is-error";
    case "offline":
    case "pending":
    case "not-connected":
      return "sync-dot is-muted";
  }
}

export function SyncStatusPopup({
  status,
  lastSyncedAt,
  conflictCount,
  logCount,
  remindersOff = false,
  folderChangedPaused = false,
  narrow,
  anchor,
  onSyncNow,
  onShowConflicts,
  onUpdateToken,
  onConnectGitHub,
  onOpenSyncLog,
  onOpenNotificationSettings,
  onSetupSyncForFolder,
  onClose,
}: SyncStatusPopupProps) {
  const popupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (popupRef.current && target && popupRef.current.contains(target)) {
        return;
      }
      if (
        target instanceof Element &&
        target.closest(".sync-status-btn") !== null
      ) {
        return;
      }
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  const connected = status.kind !== "not-connected";
  const lastTime = lastSyncedAt ? formatShortTime(lastSyncedAt) : "";

  const style: React.CSSProperties = narrow
    ? {
        left: `${Math.max(8, Math.min(anchor.left, window.innerWidth - 280))}px`,
        top: `${anchor.bottom + 4}px`,
      }
    : {
        left: `${Math.max(8, Math.min(anchor.left, window.innerWidth - 280))}px`,
        bottom: `${Math.max(8, window.innerHeight - anchor.top + 6)}px`,
      };

  return (
    <div
      ref={popupRef}
      className={`sync-status-popup${narrow ? " is-narrow" : ""}`}
      role="dialog"
      aria-label="Sync status"
      style={style}
    >
      <div className="sync-popup-header">
        <span className={dotClassFor(status)} aria-hidden="true" />
        <span className="sync-popup-title">{statusLabel(status)}</span>
      </div>
      {connected && (
        <div className="sync-popup-meta">
          {lastTime ? `Last synced ${lastTime}` : "Not synced yet"}
        </div>
      )}
      {status.kind === "error" && (
        <div className="sync-popup-error" role="alert">
          <div>{status.message}</div>
          {folderChangedPaused && onSetupSyncForFolder && (
            <button
              type="button"
              className="dialog-btn dialog-btn-primary sync-popup-folder-btn"
              onClick={() => {
                onClose();
                onSetupSyncForFolder();
              }}
            >
              Set up sync for this folder
            </button>
          )}
        </div>
      )}
      {connected && remindersOff && (
        <div className="sync-popup-reminder-off">
          <span>Reminders are off.</span>
          {onOpenNotificationSettings && (
            <button
              type="button"
              className="connect-link-btn"
              onClick={() => {
                onClose();
                onOpenNotificationSettings();
              }}
            >
              System settings
            </button>
          )}
        </div>
      )}
      <div className="sync-popup-divider" role="separator" />
      <div className="sync-popup-actions">
        {connected ? (
          <>
            <button
              type="button"
              className="row-menu-item"
              disabled={status.kind === "syncing"}
              onClick={() => {
                onClose();
                onSyncNow();
              }}
            >
              Sync now
            </button>
            {conflictCount > 0 && (
              <button
                type="button"
                className="row-menu-item"
                onClick={() => {
                  onClose();
                  onShowConflicts();
                }}
              >
                Show conflicts ({conflictCount})
              </button>
            )}
            {status.kind === "error" && status.needsToken && (
              <button
                type="button"
                className="row-menu-item"
                onClick={() => {
                  onClose();
                  onUpdateToken();
                }}
              >
                Update token
              </button>
            )}
            <button
              type="button"
              className="row-menu-item"
              onClick={() => {
                onClose();
                onOpenSyncLog();
              }}
            >
              Sync log
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="row-menu-item"
              onClick={() => {
                onClose();
                onConnectGitHub();
              }}
            >
              Connect GitHub…
            </button>
            {logCount > 0 && (
              <button
                type="button"
                className="row-menu-item"
                onClick={() => {
                  onClose();
                  onOpenSyncLog();
                }}
              >
                Sync log
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
