import type { RefObject } from "react";
import type { StoredConflict } from "../core/conflicts";
import type { PagePlace } from "../core/device-state";
import type { FoldKey } from "../core/fold-state";
import type { TreeNode } from "../core/pages";
import type { FindOptions } from "../editor/find-replace";
import { Breadcrumb } from "./Breadcrumb";
import { ConflictBanner } from "./ConflictBanner";
import { ConflictCompare } from "./ConflictCompare";
import {
  Editor,
  type EditorHandle,
  type EditorMatchHighlight,
} from "./Editor";
import { FindBar } from "./FindBar";
import { NavButtons } from "./NavButtons";

export interface PageFindBarProps {
  query: string;
  replacement: string;
  showReplace: boolean;
  options: FindOptions;
  matchCount: number;
  activeIndex: number;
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

interface PageViewProps {
  openPath: string | null;
  content: string | null;
  initialPlace: PagePlace | null;
  initialFolds: readonly FoldKey[];
  initialPeeks: readonly FoldKey[];
  loadVersion: number;
  error: string | null;
  saveError: string | null;
  narrow: boolean;
  canNavBack: boolean;
  canNavForward: boolean;
  onNavBack: () => void;
  onNavForward: () => void;
  editorRef: RefObject<EditorHandle | null>;
  listIndent: 2 | 4;
  shortcutsByKey: ReadonlyMap<string, string>;
  tree: TreeNode[];
  recentPages: string[];
  onOpenPageLink: (target: string) => void;
  matchHighlight: EditorMatchHighlight | null;
  findBar: PageFindBarProps | null;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  onCloseMatches: () => void;
  onChange: (path: string, text: string) => void;
  onPlaceChange: (path: string, place: PagePlace) => void;
  onFoldsChange: (path: string, keys: FoldKey[]) => void;
  onPeeksChange: (path: string, keys: FoldKey[]) => void;
  onOpenPage: (path: string) => void;
  onCopyPath?: (displayPath: string) => void;
  onCopyLink?: (path: string) => void;
  onCopyWebLink?: (path: string) => void;
  onBack: () => void;
  onOpenPageMenu: (path: string) => void;
  onOpenShare?: () => void;
  isPublicShared?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  pageIcons?: Readonly<Record<string, string>>;
  pageIcon?: string | null;
  onOpenIconPicker?: (anchor: { x: number; y: number } | null) => void;
  onInsertImage?: () => void;
  onAttachFile?: () => void;
  onAssetAdded?: () => void;
  onNotice?: (message: string) => void;
  conflict?: StoredConflict | null;
  compareOpen?: boolean;
  compareLocalText?: string;
  conflictBusy?: boolean;
  onToggleCompare?: () => void;
  onKeepMine?: () => void;
  onTakeTheirs?: () => void;
  onKeepBoth?: () => void;
}

export function PageView({
  openPath,
  content,
  initialPlace,
  initialFolds,
  initialPeeks,
  loadVersion,
  error,
  saveError,
  narrow,
  canNavBack,
  canNavForward,
  onNavBack,
  onNavForward,
  editorRef,
  listIndent,
  shortcutsByKey,
  tree,
  recentPages,
  onOpenPageLink,
  matchHighlight,
  findBar,
  onPrevMatch,
  onNextMatch,
  onCloseMatches,
  onChange,
  onPlaceChange,
  onFoldsChange,
  onPeeksChange,
  onOpenPage,
  onCopyPath,
  onCopyLink,
  onCopyWebLink,
  onBack,
  onOpenPageMenu,
  onOpenShare,
  isPublicShared = false,
  isFavorite = false,
  onToggleFavorite,
  pageIcons,
  pageIcon = null,
  onOpenIconPicker,
  onInsertImage,
  onAttachFile,
  onAssetAdded,
  onNotice,
  conflict = null,
  compareOpen = false,
  compareLocalText = "",
  conflictBusy = false,
  onToggleCompare,
  onKeepMine,
  onTakeTheirs,
  onKeepBoth,
}: PageViewProps) {
  const navButtons = !narrow ? (
    <NavButtons
      canBack={canNavBack}
      canForward={canNavForward}
      onBack={onNavBack}
      onForward={onNavForward}
    />
  ) : null;

  if (openPath === null) {
    return (
      <main className="page-area">
        {!narrow && <header className="page-header">{navButtons}</header>}
        <div className="page-empty">
          <div className="page-empty-text">Choose a page</div>
        </div>
      </main>
    );
  }

  const totalMatches = matchHighlight?.matches.length ?? 0;
  const activeNum =
    totalMatches > 0 && matchHighlight
      ? Math.min(Math.max(0, matchHighlight.activeIndex), totalMatches - 1) + 1
      : 0;

  const matchBar =
    !findBar && matchHighlight ? (
    <div
      className={`match-bar${narrow ? " is-narrow" : ""}`}
      role="region"
      aria-label="Search matches in page"
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (e.shiftKey) {
            onPrevMatch();
          } else {
            onNextMatch();
          }
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCloseMatches();
        }
      }}
    >
      <span className="match-bar-count">
        {activeNum} of {totalMatches}
      </span>
      <button
        type="button"
        className="match-bar-btn"
        aria-label="Previous match"
        title="Previous match (Shift+F3)"
        disabled={totalMatches === 0}
        onClick={onPrevMatch}
      >
        ↑
      </button>
      <button
        type="button"
        className="match-bar-btn"
        aria-label="Next match"
        title="Next match (F3)"
        disabled={totalMatches === 0}
        onClick={onNextMatch}
      >
        ↓
      </button>
      <button
        type="button"
        className="match-bar-btn"
        aria-label="Close match highlights"
        title="Close (Esc)"
        onClick={onCloseMatches}
      >
        ×
      </button>
    </div>
  ) : null;

  const insertImageBtn =
    !narrow && onInsertImage ? (
      <button
        type="button"
        className="page-header-action-btn"
        aria-label="Insert image"
        title="Insert image"
        onClick={onInsertImage}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="3"
            width="12"
            height="10"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          <circle cx="5.5" cy="6.5" r="1.1" fill="currentColor" />
          <path
            d="M3.5 11.5L6.7 8.3L9 10.6L10.8 8.8L12.8 11.5"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    ) : null;

  const attachFileBtn =
    !narrow && onAttachFile ? (
      <button
        type="button"
        className="page-header-action-btn"
        aria-label="Attach file"
        title="Attach file"
        onClick={onAttachFile}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M11.8 4.8L6.5 10.1a1.75 1.75 0 01-2.5-2.5l5.8-5.8a2.85 2.85 0 014 4L7.7 11.9a3.9 3.9 0 01-5.5-5.5l5.4-5.4"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    ) : null;

  const favoriteBtn = onToggleFavorite ? (
    <button
      type="button"
      className={`page-header-action-btn page-favorite-btn${isFavorite ? " is-favorite" : ""}`}
      aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={isFavorite}
      title={isFavorite ? "Remove from favorites" : "Add to favorites"}
      onClick={onToggleFavorite}
    >
      {isFavorite ? "★" : "☆"}
    </button>
  ) : null;

  const shareBtn =
    !narrow && onOpenShare ? (
      <button
        type="button"
        className={`page-header-action-btn page-share-btn${isPublicShared ? " is-public" : ""}`}
        aria-label={isPublicShared ? "Share (public link active)" : "Share"}
        title={isPublicShared ? "Share (public link active)" : "Share"}
        onClick={onOpenShare}
      >
        {isPublicShared && (
          <span className="page-share-dot" aria-hidden="true" />
        )}
        <span>Share</span>
      </button>
    ) : null;

  const headerRightSlot =
    matchBar || shareBtn || favoriteBtn || insertImageBtn || attachFileBtn ? (
      <div className="page-header-right">
        {matchBar}
        {shareBtn}
        {favoriteBtn}
        {insertImageBtn}
        {attachFileBtn}
      </div>
    ) : null;

  return (
    <main className="page-area">
      <Breadcrumb
        path={openPath}
        narrow={narrow}
        tree={tree}
        pageIcons={pageIcons}
        currentIcon={pageIcon}
        onOpenIconPicker={onOpenIconPicker}
        onOpenPage={onOpenPage}
        onCopyPath={onCopyPath}
        onCopyLink={onCopyLink}
        onCopyWebLink={onCopyWebLink}
        onNotice={onNotice}
        onBack={onBack}
        onOpenMenu={() => onOpenPageMenu(openPath)}
        leftSlot={navButtons}
        rightSlot={headerRightSlot}
      />
      {narrow && matchBar}
      {findBar && (
        <FindBar
          query={findBar.query}
          replacement={findBar.replacement}
          showReplace={findBar.showReplace}
          options={findBar.options}
          matchCount={findBar.matchCount}
          activeIndex={findBar.activeIndex}
          narrow={narrow}
          focusTrigger={findBar.focusTrigger}
          focusTarget={findBar.focusTarget}
          onQueryChange={findBar.onQueryChange}
          onReplacementChange={findBar.onReplacementChange}
          onToggleMatchCase={findBar.onToggleMatchCase}
          onToggleWholeWord={findBar.onToggleWholeWord}
          onPrev={findBar.onPrev}
          onNext={findBar.onNext}
          onReplace={findBar.onReplace}
          onReplaceAll={findBar.onReplaceAll}
          onClose={findBar.onClose}
        />
      )}
      {saveError && (
        <div className="save-error" role="alert">
          {saveError}
        </div>
      )}
      {conflict && onToggleCompare && onKeepMine && onTakeTheirs && onKeepBoth && (
        <ConflictBanner
          conflict={conflict}
          compareOpen={compareOpen}
          narrow={narrow}
          busy={conflictBusy}
          onToggleCompare={onToggleCompare}
          onKeepMine={onKeepMine}
          onTakeTheirs={onTakeTheirs}
          onKeepBoth={onKeepBoth}
        />
      )}
      {error ? (
        <div className="page-body">
          <div className="page-error">{error}</div>
        </div>
      ) : content !== null ? (
        <div
          className={`page-editor-area${conflict && compareOpen ? " has-compare" : ""}`}
        >
          <Editor
            ref={editorRef}
            pagePath={openPath}
            initialText={content}
            initialPlace={initialPlace}
            initialFolds={initialFolds}
            initialPeeks={initialPeeks}
            loadVersion={loadVersion}
            matchHighlight={matchHighlight}
            narrow={narrow}
            listIndent={listIndent}
            shortcutsByKey={shortcutsByKey}
            tree={tree}
            recentPages={recentPages}
            onOpenPageLink={onOpenPageLink}
            onChange={onChange}
            onPlaceChange={onPlaceChange}
            onFoldsChange={onFoldsChange}
            onPeeksChange={onPeeksChange}
            onAssetAdded={onAssetAdded}
            onNotice={onNotice}
          />
          {conflict && compareOpen && onToggleCompare && (
            <ConflictCompare
              localText={compareLocalText}
              remoteText={conflict.remoteText}
              narrow={narrow}
              onClose={onToggleCompare}
            />
          )}
        </div>
      ) : (
        <div className="page-body" />
      )}
    </main>
  );
}
