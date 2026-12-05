import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface LinkFormProps {
  initialText: string;
  initialUrl: string;
  anchor: { x: number; y: number };
  onSubmit: (text: string, url: string) => void;
  onCancel: () => void;
}

export function LinkForm({
  initialText,
  initialUrl,
  anchor,
  onSubmit,
  onCancel,
}: LinkFormProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const textRef = useRef<HTMLInputElement | null>(null);
  const urlRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState(initialUrl);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));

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
  }, [anchor]);

  useEffect(() => {
    // Focus URL when Text is already filled; otherwise focus Text.
    if (initialText.trim().length > 0) {
      urlRef.current?.focus();
      urlRef.current?.select();
    } else {
      textRef.current?.focus();
    }
  }, [initialText]);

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

  const canSubmit = url.trim().length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(text, url.trim());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key === "Enter" &&
      !e.nativeEvent.isComposing &&
      (e.target as HTMLElement)?.tagName === "INPUT"
    ) {
      e.preventDefault();
      if (canSubmit) {
        onSubmit(text, url.trim());
      }
    }
  };

  return (
    <form
      ref={formRef}
      className="link-form"
      role="dialog"
      aria-label="Edit link"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
    >
      <label className="link-form-field">
        <span className="link-form-label">Text</span>
        <input
          ref={textRef}
          type="text"
          className="link-form-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Link text"
        />
      </label>
      <label className="link-form-field">
        <span className="link-form-label">URL</span>
        <input
          ref={urlRef}
          type="text"
          className="link-form-input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com"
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
