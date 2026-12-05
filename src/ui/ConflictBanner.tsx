import type { StoredConflict } from "../core/conflicts";

interface ConflictBannerProps {
  conflict: StoredConflict;
  compareOpen: boolean;
  narrow: boolean;
  busy: boolean;
  onToggleCompare: () => void;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
  onKeepBoth: () => void;
}

export function ConflictBanner({
  conflict,
  compareOpen,
  narrow,
  busy,
  onToggleCompare,
  onKeepMine,
  onTakeTheirs,
  onKeepBoth,
}: ConflictBannerProps) {
  const message =
    conflict.kind === "add-add"
      ? "This page was also created on another device."
      : "This page was also changed on another device.";

  return (
    <div
      className={`conflict-banner${narrow ? " is-narrow" : ""}`}
      role="region"
      aria-label="Sync conflict"
    >
      <div className="conflict-banner-text">
        <span className="conflict-banner-icon" aria-hidden="true">
          ⚠
        </span>
        <span>{message}</span>
      </div>
      <div className="conflict-banner-actions">
        <button
          type="button"
          className={`conflict-btn${compareOpen ? " is-active" : ""}`}
          aria-pressed={compareOpen}
          disabled={busy}
          onClick={onToggleCompare}
        >
          Compare
        </button>
        <button
          type="button"
          className="conflict-btn"
          disabled={busy}
          onClick={onKeepMine}
        >
          Keep mine
        </button>
        <button
          type="button"
          className="conflict-btn"
          disabled={busy}
          onClick={onTakeTheirs}
        >
          Take theirs
        </button>
        <button
          type="button"
          className="conflict-btn conflict-btn-primary"
          disabled={busy}
          onClick={onKeepBoth}
        >
          Keep both
        </button>
      </div>
    </div>
  );
}
