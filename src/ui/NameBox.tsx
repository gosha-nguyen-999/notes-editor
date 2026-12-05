import { type ReactNode, useEffect, useRef, useState } from "react";

interface NameBoxProps {
  initialValue: string;
  selectAll: boolean;
  depth: number;
  leadingSlot?: ReactNode;
  error: string | null;
  onClearError: () => void;
  onSubmit: (value: string) => Promise<void>;
  onCancel: () => void;
}

export function NameBox({
  initialValue,
  selectAll,
  depth,
  leadingSlot,
  error,
  onClearError,
  onSubmit,
  onCancel,
}: NameBoxProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closedRef = useRef(false);
  const submittingRef = useRef(false);
  const lastFailedValueRef = useRef<string | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (selectAll) {
      input.select();
    }
    input.scrollIntoView({ block: "nearest" });
  }, [selectAll]);

  const submit = async (text: string) => {
    if (closedRef.current || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await onSubmit(text);
    } finally {
      submittingRef.current = false;
      if (!closedRef.current) {
        lastFailedValueRef.current = text;
      }
    }
  };

  return (
    <div
      className="name-box-wrap"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="name-box-row"
        style={{
          paddingLeft: `calc(var(--space-2) + ${depth} * var(--indent))`,
        }}
      >
        {leadingSlot ?? <span className="tree-arrow-spacer" aria-hidden="true" />}
        <input
          ref={inputRef}
          type="text"
          className={`name-box-input${error ? " has-error" : ""}`}
          placeholder="Page name"
          aria-label="Page name"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            lastFailedValueRef.current = null;
            if (error !== null) {
              onClearError();
            }
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              void submit(value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              closedRef.current = true;
              onCancel();
            }
          }}
          onBlur={() => {
            if (closedRef.current || submittingRef.current) return;
            if (value.trim() === "") {
              closedRef.current = true;
              onCancel();
              return;
            }
            if (error !== null && value === lastFailedValueRef.current) {
              return;
            }
            void submit(value);
          }}
        />
      </div>
      {error && (
        <div
          className="name-box-error"
          role="alert"
          style={{
            paddingLeft: `calc(var(--space-2) + ${depth} * var(--indent) + var(--indent) + var(--space-1))`,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
