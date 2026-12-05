interface NavButtonsProps {
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
}

export function NavButtons({
  canBack,
  canForward,
  onBack,
  onForward,
}: NavButtonsProps) {
  return (
    <div className="nav-buttons">
      <button
        type="button"
        className="nav-button"
        aria-label="Back"
        title="Back (Alt+[)"
        disabled={!canBack}
        onClick={onBack}
      >
        ‹
      </button>
      <button
        type="button"
        className="nav-button"
        aria-label="Forward"
        title="Forward (Alt+])"
        disabled={!canForward}
        onClick={onForward}
      >
        ›
      </button>
    </div>
  );
}
