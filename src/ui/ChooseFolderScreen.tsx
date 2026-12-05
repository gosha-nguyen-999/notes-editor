import { displayRoot } from "../core/long-paths";

export interface ChooseFolderScreenProps {
  legacyRoot?: string | null;
  busy?: boolean;
  error?: string | null;
  onChooseFolder: () => void;
  onUseLegacyFolder?: () => void;
}

export function ChooseFolderScreen({
  legacyRoot = null,
  busy = false,
  error = null,
  onChooseFolder,
  onUseLegacyFolder,
}: ChooseFolderScreenProps) {
  return (
    <div className="choose-folder-screen">
      <div className="choose-folder-card">
        <h1 className="choose-folder-title">Choose where your notes live</h1>
        <p className="choose-folder-body">
          Notes are plain .md files saved directly in that folder, so you can
          open or back them up with any program.
        </p>
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        <div className="choose-folder-actions">
          <button
            type="button"
            className="dialog-btn dialog-btn-primary"
            disabled={busy}
            onClick={onChooseFolder}
          >
            Choose folder…
          </button>
          {legacyRoot && onUseLegacyFolder && (
            <div className="choose-folder-legacy">
              <button
                type="button"
                className="dialog-btn"
                disabled={busy}
                onClick={onUseLegacyFolder}
              >
                Keep using the current notes folder
              </button>
              <div className="choose-folder-legacy-path">
                {displayRoot(legacyRoot)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
