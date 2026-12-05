import { Breadcrumb } from "./Breadcrumb";

interface PageViewProps {
  openPath: string | null;
  content: string | null;
  error: string | null;
  narrow: boolean;
  onOpenPage: (path: string) => void;
  onBack: () => void;
}

export function PageView({
  openPath,
  content,
  error,
  narrow,
  onOpenPage,
  onBack,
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
      />
      <div className="page-body">
        {error ? (
          <div className="page-error">{error}</div>
        ) : (
          <pre className="page-content">{content ?? ""}</pre>
        )}
      </div>
    </main>
  );
}
