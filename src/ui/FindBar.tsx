import { useEffect, useRef } from "react";
import type { FindOptions } from "../editor/find-replace";

interface FindBarProps {
  query: string;
  replacement: string;
  showReplace: boolean;
  options: FindOptions;
  matchCount: number;
  activeIndex: number;
  narrow: boolean;
  focusTrigger: number;
  focusTarget: "find" | "replace";
  onQueryChange: (next: string) => void;
  onReplacementChange: (next: string) => void;
  onToggleMatchCase: () => void;
  onToggleWholeWord: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export function FindBar({
  query,
  replacement,
  showReplace,
  options,
  matchCount,
  activeIndex,
  narrow,
  focusTrigger,
  focusTarget,
  onQueryChange,
  onReplacementChange,
  onToggleMatchCase,
  onToggleWholeWord,
  onPrev,
  onNext,
  onReplace,
  onReplaceAll,
  onClose,
}: FindBarProps) {
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusTarget === "replace" && showReplace && replaceInputRef.current) {
      replaceInputRef.current.focus();
      replaceInputRef.current.select();
    } else if (findInputRef.current) {
      findInputRef.current.focus();
      findInputRef.current.select();
    }
  }, [focusTrigger, focusTarget, showReplace]);

  const trimmedQuery = query.trim();
  const countLabel =
    trimmedQuery.length === 0
      ? ""
      : matchCount > 0 && activeIndex >= 0
        ? `${activeIndex + 1} of ${matchCount}`
        : "No matches";

  const handleBarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "F3") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        onPrev();
      } else {
        onNext();
      }
    }
  };

  return (
    <div
      className={`find-bar${narrow ? " is-narrow" : ""}`}
      role="region"
      aria-label="Find and replace in page"
      onKeyDown={handleBarKeyDown}
    >
      <div className="find-bar-row">
        <input
          ref={findInputRef}
          type="text"
          className="find-bar-input"
          value={query}
          placeholder="Find"
          aria-label="Find in page"
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (e.shiftKey) {
                onPrev();
              } else {
                onNext();
              }
            }
          }}
        />
        <div className="find-bar-controls">
          <button
            type="button"
            className={`find-bar-toggle${options.matchCase ? " is-active" : ""}`}
            aria-label="Match case"
            aria-pressed={options.matchCase}
            title="Match case"
            onClick={onToggleMatchCase}
          >
            Aa
          </button>
          <button
            type="button"
            className={`find-bar-toggle${options.wholeWord ? " is-active" : ""}`}
            aria-label="Whole word"
            aria-pressed={options.wholeWord}
            title="Whole word"
            onClick={onToggleWholeWord}
          >
            W
          </button>
          {countLabel && (
            <span
              className={`find-bar-count${matchCount === 0 ? " is-empty" : ""}`}
            >
              {countLabel}
            </span>
          )}
          <button
            type="button"
            className="match-bar-btn"
            aria-label="Previous match"
            title="Previous match (Shift+F3)"
            disabled={matchCount === 0}
            onClick={onPrev}
          >
            ↑
          </button>
          <button
            type="button"
            className="match-bar-btn"
            aria-label="Next match"
            title="Next match (F3)"
            disabled={matchCount === 0}
            onClick={onNext}
          >
            ↓
          </button>
          <button
            type="button"
            className="match-bar-btn"
            aria-label="Close find bar"
            title="Close (Esc)"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>
      {showReplace && (
        <div className="find-bar-row">
          <input
            ref={replaceInputRef}
            type="text"
            className="find-bar-input"
            value={replacement}
            placeholder="Replace"
            aria-label="Replace with"
            onChange={(e) => onReplacementChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onReplace();
              }
            }}
          />
          <div className="find-bar-controls">
            <button
              type="button"
              className="find-bar-action"
              disabled={matchCount === 0}
              onClick={onReplace}
            >
              Replace
            </button>
            <button
              type="button"
              className="find-bar-action"
              disabled={matchCount === 0}
              onClick={onReplaceAll}
            >
              Replace all
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
