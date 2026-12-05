import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shortenUrl, type LinkInfo } from "../editor/links";

interface LinkPopupProps {
  link: LinkInfo;
  anchor: { x: number; y: number };
  onOpen: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onClose: () => void;
}

export function LinkPopup({
  link,
  anchor,
  onOpen,
  onEdit,
  onCopy,
  onClose,
}: LinkPopupProps) {
  const popupRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));

  useLayoutEffect(() => {
    if (!popupRef.current) return;
    const rect = popupRef.current.getBoundingClientRect();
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
  }, [anchor, link.href]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={popupRef}
      className="link-popup"
      role="dialog"
      aria-label="Link actions"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <div className="link-popup-actions">
        <button
          type="button"
          className="link-popup-btn"
          onClick={onOpen}
        >
          Open
        </button>
        <span className="link-popup-sep" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          className="link-popup-btn"
          onClick={onEdit}
        >
          Edit
        </button>
        <span className="link-popup-sep" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          className="link-popup-btn"
          onClick={onCopy}
        >
          Copy
        </button>
      </div>
      <div className="link-popup-href" title={link.href}>
        {shortenUrl(link.href)}
      </div>
    </div>
  );
}
