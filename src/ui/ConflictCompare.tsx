import { useMemo } from "react";
import { diffRemoteLines } from "../core/conflicts";

interface ConflictCompareProps {
  localText: string;
  remoteText: string;
  narrow: boolean;
  onClose: () => void;
}

export function ConflictCompare({
  localText,
  remoteText,
  narrow,
  onClose,
}: ConflictCompareProps) {
  const lines = useMemo(
    () => diffRemoteLines(localText, remoteText),
    [localText, remoteText],
  );

  return (
    <section
      className={`conflict-compare${narrow ? " is-narrow" : ""}`}
      aria-label="Other device's version"
    >
      <div className="conflict-compare-header">
        <span className="conflict-compare-title">Other device&apos;s version</span>
        <button
          type="button"
          className="conflict-compare-close"
          aria-label="Close compare"
          title="Close compare"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="conflict-compare-body" tabIndex={0}>
        {lines.map((line, i) => (
          <div
            key={i}
            className={`conflict-compare-line${line.changed ? " is-diff" : ""}`}
          >
            {line.text.length > 0 ? line.text : "\u00a0"}
          </div>
        ))}
      </div>
    </section>
  );
}
