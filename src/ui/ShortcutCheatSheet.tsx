import { useEffect } from "react";
import {
  COMMANDS,
  type CommandGroup,
  type Platform,
} from "../core/shortcuts";

interface ShortcutCheatSheetProps {
  platform: Platform;
  byCommand: Record<string, string | null>;
  problems: readonly string[];
  onClose: () => void;
}

const GROUP_ORDER: readonly CommandGroup[] = [
  "Format",
  "Lists",
  "Pages",
  "Navigation",
  "Other",
];

const BUILTIN_EDITOR_SHORTCUTS: readonly { label: string; keys: string }[] = [
  { label: "Undo / Redo", keys: "Ctrl+Z / Ctrl+Y" },
  { label: "Delete line", keys: "Ctrl+Shift+K" },
  { label: "Fold / unfold", keys: "Ctrl+Shift+[ / ]" },
  { label: "Fold / unfold all", keys: "Ctrl+Alt+[ / ]" },
  { label: "Next / previous match", keys: "F3 / Shift+F3" },
];

export function ShortcutCheatSheet({
  platform,
  byCommand,
  problems,
  onClose,
}: ShortcutCheatSheetProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const activeCommands = COMMANDS.filter(
    (c) => platform === "desktop" || c.android !== false,
  );

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="dialog cheat-sheet-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
      >
        <div className="cheat-sheet-header">
          <div className="dialog-title">Keyboard shortcuts</div>
          <button
            type="button"
            className="match-bar-btn"
            aria-label="Close keyboard shortcuts"
            title="Close (Esc)"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="cheat-sheet-body">
          {GROUP_ORDER.map((group) => {
            const items = activeCommands.filter((c) => c.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} className="cheat-sheet-group">
                <h3 className="cheat-sheet-group-title">{group}</h3>
                <div className="cheat-sheet-list">
                  {items.map((cmd) => {
                    const key = byCommand[cmd.id] ?? null;
                    return (
                      <div key={cmd.id} className="cheat-sheet-row">
                        <span className="cheat-sheet-label">{cmd.label}</span>
                        {key ? (
                          <kbd className="cheat-sheet-key">{key}</kbd>
                        ) : (
                          <span className="cheat-sheet-off">off</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <section className="cheat-sheet-group">
            <h3 className="cheat-sheet-group-title">Editor</h3>
            <div className="cheat-sheet-list">
              {BUILTIN_EDITOR_SHORTCUTS.map((item) => (
                <div key={item.label} className="cheat-sheet-row">
                  <span className="cheat-sheet-label">{item.label}</span>
                  <kbd className="cheat-sheet-key">{item.keys}</kbd>
                </div>
              ))}
            </div>
          </section>

          {problems.length > 0 && (
            <section className="cheat-sheet-group cheat-sheet-problems">
              <h3 className="cheat-sheet-group-title">Settings problems</h3>
              <ul className="cheat-sheet-problem-list">
                {problems.map((problem, idx) => (
                  <li key={idx} className="cheat-sheet-problem-item">
                    {problem}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
