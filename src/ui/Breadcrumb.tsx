import { Fragment, type ReactNode, useEffect, useState } from "react";
import { breadcrumb } from "../core/tree-view";

interface BreadcrumbProps {
  path: string;
  narrow: boolean;
  onOpenPage: (path: string) => void;
  onBack?: () => void;
  onOpenMenu?: () => void;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
}

export function Breadcrumb({
  path,
  narrow,
  onOpenPage,
  onBack,
  onOpenMenu,
  leftSlot,
  rightSlot,
}: BreadcrumbProps) {
  const parts = breadcrumb(path);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [path]);

  const collapsedNarrow = narrow && parts.length > 2 && !expanded;

  return (
    <header className="page-header">
      {narrow && (
        <button
          type="button"
          className="back-button"
          aria-label="Back to pages"
          onClick={onBack}
        >
          ‹
        </button>
      )}
      {!narrow && leftSlot}
      <nav className="breadcrumb" aria-label="Breadcrumb">
        {collapsedNarrow ? (
          <>
            <button
              type="button"
              className="breadcrumb-part breadcrumb-ellipsis"
              aria-label="Show full breadcrumb"
              onClick={() => setExpanded(true)}
            >
              …
            </button>
            <span className="breadcrumb-sep" aria-hidden="true">
              ›
            </span>
            <span className="breadcrumb-current">
              {parts[parts.length - 1].name}
            </span>
          </>
        ) : (
          parts.map((part, idx) => {
            const isLast = idx === parts.length - 1;
            return (
              <Fragment key={part.path}>
                {idx > 0 && (
                  <span className="breadcrumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                {isLast ? (
                  <span className="breadcrumb-current">{part.name}</span>
                ) : (
                  <button
                    type="button"
                    className="breadcrumb-part"
                    onClick={() => onOpenPage(part.path)}
                  >
                    {part.name}
                  </button>
                )}
              </Fragment>
            );
          })
        )}
      </nav>
      {!narrow && rightSlot}
      {narrow && onOpenMenu && (
        <button
          type="button"
          className="page-menu-button"
          aria-label="Page actions"
          onClick={onOpenMenu}
        >
          ⋯
        </button>
      )}
    </header>
  );
}
