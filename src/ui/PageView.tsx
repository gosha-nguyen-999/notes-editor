import type { RefObject } from "react";
import type { PagePlace } from "../core/device-state";
import { Breadcrumb } from "./Breadcrumb";
import { Editor, type EditorHandle } from "./Editor";

interface PageViewProps {
  openPath: string | null;
  content: string | null;
  initialPlace: PagePlace | null;
  loadVersion: number;
  error: string | null;
  saveError: string | null;
  narrow: boolean;
  editorRef: RefObject<EditorHandle | null>;
  onChange: (path: string, text: string) => void;
  onPlaceChange: (path: string, place: PagePlace) => void;
  onOpenPage: (path: string) => void;
  onBack: () => void;
  onOpenPageMenu: (path: string) => void;
}

export function PageView({
  openPath,
  content,
  initialPlace,
  loadVersion,
  error,
  saveError,
  narrow,
  editorRef,
  onChange,
  onPlaceChange,
  onOpenPage,
  onBack,
  onOpenPageMenu,
}: PageViewProps) {
  if (openPath === null) {
    return (
      <main className="page-area page-empty">
        <div className="page-empty-text">Choose a page</div>
      </main>
    );
  }

  return (
    <main className="page-area">
      <Breadcrumb
        path={openPath}
        narrow={narrow}
        onOpenPage={onOpenPage}
        onBack={onBack}
        onOpenMenu={() => onOpenPageMenu(openPath)}
      />
      {saveError && (
        <div className="save-error" role="alert">
          {saveError}
        </div>
      )}
      {error ? (
        <div className="page-body">
          <div className="page-error">{error}</div>
        </div>
      ) : content !== null ? (
        <Editor
          ref={editorRef}
          pagePath={openPath}
          initialText={content}
          initialPlace={initialPlace}
          loadVersion={loadVersion}
          onChange={onChange}
          onPlaceChange={onPlaceChange}
        />
      ) : (
        <div className="page-body" />
      )}
    </main>
  );
}
