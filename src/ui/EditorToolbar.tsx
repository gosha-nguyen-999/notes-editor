import {
  TOOLBAR_ITEMS,
  type ToolbarItem,
  type ToolbarState,
} from "../editor/toolbar";

export interface EditorToolbarProps {
  state: ToolbarState;
  canUndo: boolean;
  bottomOffset: number;
  onAction: (item: ToolbarItem) => void;
}

function ToolbarIcon({ item }: { item: ToolbarItem }) {
  switch (item) {
    case "outdent":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M3 4.5h14M9 8.5h8M9 12.5h8M3 16.5h14M6.5 7.5L3 10.5l3.5 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "indent":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M3 4.5h14M9 8.5h8M9 12.5h8M3 16.5h14M3 7.5l3.5 3-3.5 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "checkbox":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="13"
            height="13"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path
            d="M6.8 10.2l2.2 2.2 4.4-4.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "bold":
      return <span className="editor-toolbar-glyph-bold">B</span>;
    case "link":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M8.5 11.5l3-3M7.5 13.5l-1.3 1.3a3 3 0 01-4.2-4.2l2.1-2.1a3 3 0 014.2 0M12.5 6.5l1.3-1.3a3 3 0 014.2 4.2l-2.1 2.1a3 3 0 01-4.2 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "toggle":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M6.5 4.8L15 10l-8.5 5.2V4.8z"
            fill="currentColor"
          />
        </svg>
      );
    case "undo":
      return (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M7.5 6L3.5 9.5l4 3.5M4 9.5h8a4 4 0 010 8h-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

const LABELS: Record<ToolbarItem, string> = {
  outdent: "Outdent",
  indent: "Indent",
  checkbox: "Checkbox",
  bold: "Bold",
  link: "Link",
  toggle: "Toggle block",
  undo: "Undo",
};

export function EditorToolbar({
  state,
  canUndo,
  bottomOffset,
  onAction,
}: EditorToolbarProps) {
  const isDisabled = (item: ToolbarItem): boolean => {
    switch (item) {
      case "outdent":
        return !state.inList || !state.canOutdent;
      case "indent":
        return !state.inList;
      case "toggle":
        return state.inToggleTitle;
      case "undo":
        return !canUndo;
      default:
        return false;
    }
  };

  const isPressed = (item: ToolbarItem): boolean | undefined => {
    if (item === "bold") return state.inBold;
    return undefined;
  };

  return (
    <div
      className="editor-toolbar"
      role="toolbar"
      aria-label="Formatting toolbar"
      style={{ bottom: `${bottomOffset}px` }}
      onPointerDown={(e) => {
        // Keep focus in the editor and never close the soft keyboard.
        e.preventDefault();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
      }}
    >
      {TOOLBAR_ITEMS.map((item) => {
        const disabled = isDisabled(item);
        const pressed = isPressed(item);
        return (
          <button
            key={item}
            type="button"
            tabIndex={-1}
            className={`editor-toolbar-btn${pressed ? " is-active" : ""}`}
            aria-label={LABELS[item]}
            aria-pressed={pressed}
            disabled={disabled}
            onPointerDown={(e) => {
              e.preventDefault();
            }}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={() => {
              if (!disabled) {
                onAction(item);
              }
            }}
          >
            <ToolbarIcon item={item} />
          </button>
        );
      })}
    </div>
  );
}
