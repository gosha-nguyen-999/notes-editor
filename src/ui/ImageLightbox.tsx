import { useEffect, useRef } from "react";
import type { ImageLightboxRequest } from "../editor/images-extension";

interface ImageLightboxProps {
  image: ImageLightboxRequest;
  onClose: () => void;
}

export function ImageLightbox({ image, onClose }: ImageLightboxProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="image-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${image.alt || image.fileName}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <button
        ref={closeRef}
        type="button"
        className="image-lightbox-close"
        aria-label="Close image preview"
        title="Close (Esc)"
        onClick={onClose}
      >
        ×
      </button>
      <img
        className="image-lightbox-img"
        src={image.src}
        alt={image.alt || image.fileName}
        draggable={false}
      />
      {(image.alt || image.fileName) && (
        <div className="image-lightbox-caption">
          {image.alt || image.fileName}
        </div>
      )}
    </div>
  );
}
