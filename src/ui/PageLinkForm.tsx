import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TreeNode } from "../core/pages";
import { pagePickerResults } from "../editor/page-links-editor";

interface PageLinkFormProps {
  initialTarget: string;
  initialLabel: string;
  tree: TreeNode[];
  recent: string[];
  currentPath: string | null;
  anchor: { x: number; y: number };
  onSubmit: (target: string, label: string | null) => void;
  onCancel: () => void;
}

function isValidTargetInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  return trimmed.split("/").every((seg) => seg.trim().length > 0);
}

export function PageLinkForm({
  initialTarget,
  initialLabel,
  tree,
  recent,
  currentPath,
  anchor,
  onSubmit,
  onCancel,
}: PageLinkFormProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const targetRef = useRef<HTMLInputElement | null>(null);
  const [target, setTarget] = useState(initialTarget);
  const [label, setLabel] = useState(initialLabel);
  const [targetFocused, setTargetFocused] = useState(true);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));

  const suggestions = useMemo(() => {
    if (!targetFocused) return [];
    const results = pagePickerResults(tree, target, recent, currentPath, 5);
    const normInput = target.normalize("NFC").trim().toLowerCase();
    return results.filter(
      (item) => item.path.normalize("NFC").toLowerCase() !== normInput,
    );
  }, [tree, target, recent, currentPath, targetFocused]);

  useLayoutEffect(() => {
    if (!formRef.current) return;
    const rect = formRef.current.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    let top = anchor.y;
    if (top > maxTop && anchor.y - rect.height - 28 >= pad) {
      top = anchor.y - rect.height - 28;
    }
    setPos({
      left: Math.min(Math.max(pad, anchor.x), maxLeft),
      top: Math.min(Math.max(pad, top), maxTop),
    });
  }, [anchor, suggestions.length]);

  useEffect(() => {
    targetRef.current?.focus();
    targetRef.current?.select();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onCancel]);

  const canSubmit = isValidTargetInput(target);

  const submitForm = () => {
    if (!canSubmit) return;
    const trimmedLabel = label.trim();
    onSubmit(target.trim(), trimmedLabel.length > 0 ? trimmedLabel : null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitForm();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key === "Enter" &&
      !e.nativeEvent.isComposing &&
      (e.target as HTMLElement)?.tagName === "INPUT"
    ) {
      e.preventDefault();
      submitForm();
    }
  };

  return (
    <form
      ref={formRef}
      className="link-form page-link-form"
      role="dialog"
      aria-label="Edit page link"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
    >
      <label className="link-form-field">
        <span className="link-form-label">Page</span>
        <input
          ref={targetRef}
          type="text"
          className="link-form-input"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          onFocus={() => setTargetFocused(true)}
          onBlur={() => setTargetFocused(false)}
          placeholder="Work/Week 2"
        />
      </label>
      {suggestions.length > 0 && (
        <div
          className="page-link-form-suggestions"
          role="listbox"
          aria-label="Matching pages"
        >
          {suggestions.map((item) => (
            <button
              key={item.path}
              type="button"
              role="option"
              aria-selected={false}
              className="page-link-picker-row"
              onMouseDown={(e) => {
                e.preventDefault();
                setTarget(item.path);
              }}
            >
              <span className="page-link-picker-name">{item.name}</span>
              {item.parentLabel && (
                <span className="page-link-picker-parent">
                  {item.parentLabel}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <label className="link-form-field">
        <span className="link-form-label">Label (optional)</span>
        <input
          type="text"
          className="link-form-input"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Display text"
        />
      </label>
      <div className="link-form-actions">
        <button
          type="button"
          className="dialog-btn"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="dialog-btn dialog-btn-primary"
          disabled={!canSubmit}
        >
          OK
        </button>
      </div>
    </form>
  );
}
