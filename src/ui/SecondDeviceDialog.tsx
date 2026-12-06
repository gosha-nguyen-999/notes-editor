import { useEffect, useState } from "react";

export type SecondDeviceChoice = "merge" | "import" | "discard";

export type SecondDeviceDialogProps =
  | {
      stage: "checking";
      repoLabel: string;
    }
  | {
      stage: "foreign";
      repoLabel: string;
      busy: boolean;
      error: string | null;
      onUseForeign: () => void;
      onChooseAnotherRepo: () => void;
    }
  | {
      stage: "choice";
      repoLabel: string;
      localPageCount: number;
      importFolder: string;
      busy: boolean;
      error: string | null;
      onChoose: (choice: SecondDeviceChoice) => void;
    };

export function SecondDeviceDialog(props: SecondDeviceDialogProps) {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  useEffect(() => {
    if (props.stage !== "choice") {
      setConfirmingDiscard(false);
    }
  }, [props.stage]);

  // Non-dismissible: swallow Escape so it can't close or trigger background actions.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  if (props.stage === "checking") {
    return (
      <div className="modal-backdrop">
        <div
          className="dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="second-device-title"
        >
          <div id="second-device-title" className="dialog-title">
            Checking repository…
          </div>
          <div className="dialog-muted">Reading {props.repoLabel}…</div>
        </div>
      </div>
    );
  }

  if (props.stage === "foreign") {
    return (
      <div className="modal-backdrop">
        <div
          className="dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="second-device-title"
        >
          <div id="second-device-title" className="dialog-title">
            Use existing markdown files?
          </div>
          <div className="dialog-body">
            This repo already has markdown files that weren&apos;t made by Notes
            Editor. Use them as your notes?
          </div>
          <div className="dialog-muted">{props.repoLabel}</div>
          {props.error && (
            <div className="dialog-error" role="alert">
              {props.error}
            </div>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="dialog-btn"
              disabled={props.busy}
              onClick={props.onChooseAnotherRepo}
            >
              Choose another repo
            </button>
            <button
              type="button"
              className="dialog-btn dialog-btn-primary"
              disabled={props.busy}
              onClick={props.onUseForeign}
            >
              Use them
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pageWord = props.localPageCount === 1 ? "page" : "pages";

  if (confirmingDiscard) {
    return (
      <div className="modal-backdrop">
        <div
          className="dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="second-device-title"
        >
          <div id="second-device-title" className="dialog-title">
            Discard local notes?
          </div>
          <div className="dialog-body">
            {props.localPageCount} {pageWord} on this device will be removed
            from the notes folder. A copy is kept on this device for 30 days.
          </div>
          {props.error && (
            <div className="dialog-error" role="alert">
              {props.error}
            </div>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="dialog-btn"
              disabled={props.busy}
              onClick={() => setConfirmingDiscard(false)}
            >
              Back
            </button>
            <button
              type="button"
              className="dialog-btn dialog-btn-danger"
              disabled={props.busy}
              onClick={() => props.onChoose("discard")}
            >
              {props.busy ? "Discarding…" : "Discard local notes"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop">
      <div
        className="dialog second-device-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="second-device-title"
      >
        <div id="second-device-title" className="dialog-title">
          This account already has notes
        </div>
        <div className="dialog-body">
          You also have {props.localPageCount} {pageWord} on this device. Choose
          what to do with them before syncing with {props.repoLabel}.
        </div>
        <div className="second-device-choices">
          <button
            type="button"
            className="second-device-choice"
            disabled={props.busy}
            onClick={() => props.onChoose("merge")}
          >
            <span className="second-device-choice-title">Merge them in</span>
            <span className="second-device-choice-desc">
              Keep both sets of notes together. Any pages with the same name
              will be marked as conflicts to resolve.
            </span>
          </button>
          <button
            type="button"
            className="second-device-choice"
            disabled={props.busy}
            onClick={() => props.onChoose("import")}
          >
            <span className="second-device-choice-title">
              Import as a separate folder
            </span>
            <span className="second-device-choice-desc">
              Move this device&apos;s notes into &ldquo;{props.importFolder}
              &rdquo;, then download from GitHub.
            </span>
          </button>
          <button
            type="button"
            className="second-device-choice is-danger"
            disabled={props.busy}
            onClick={() => setConfirmingDiscard(true)}
          >
            <span className="second-device-choice-title">
              Discard local notes
            </span>
            <span className="second-device-choice-desc">
              Remove this device&apos;s notes and download from GitHub. A backup
              copy is kept on this device for 30 days.
            </span>
          </button>
        </div>
        {props.error && (
          <div className="dialog-error" role="alert">
            {props.error}
          </div>
        )}
      </div>
    </div>
  );
}
