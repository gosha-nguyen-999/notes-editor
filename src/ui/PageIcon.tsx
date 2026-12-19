import type { ReactNode } from "react";
import { svgIconId, type SvgIconId } from "../core/page-icons";

interface PageIconProps {
  icon: string | null | undefined;
  size?: number;
  showDefault?: boolean;
  className?: string;
}

function renderBuiltInSvgPaths(id: SvgIconId): ReactNode {
  switch (id) {
    case "book":
      return (
        <>
          <path d="M3 3.5h4.2A2.3 2.3 0 019.5 5.8v7.7a1.7 1.7 0 00-1.7-1.7H3V3.5z" />
          <path d="M13 3.5H8.8A2.3 2.3 0 006.5 5.8v7.7a1.7 1.7 0 011.7-1.7H13V3.5z" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect x="2.2" y="3.2" width="11.6" height="10.6" rx="1.5" />
          <path d="M5.2 1.8v2.6M10.8 1.8v2.6M2.2 6.6h11.6" />
        </>
      );
    case "check":
      return (
        <>
          <rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2" />
          <path d="M5.3 8.2l1.9 1.9 3.6-4" />
        </>
      );
    case "code":
      return <path d="M5.6 4.8L2.4 8l3.2 3.2M10.4 4.8L13.6 8l-3.2 3.2M8.8 3.4l-1.6 9.2" />;
    case "folder":
      return (
        <path d="M2.2 4.2a1.3 1.3 0 011.3-1.3h3l1.4 1.6h4.6a1.3 1.3 0 011.3 1.3v6.1a1.3 1.3 0 01-1.3 1.3H3.5a1.3 1.3 0 01-1.3-1.3V4.2z" />
      );
    case "home":
      return (
        <>
          <path d="M2.4 7.4L8 2.6l5.6 4.8" />
          <path d="M3.8 6.4v6.4a.8.8 0 00.8.8h6.8a.8.8 0 00.8-.8V6.4" />
          <path d="M6.6 13.6v-3.4h2.8v3.4" />
        </>
      );
    case "inbox":
      return (
        <>
          <path d="M2.6 9.2l1.5-5.6h7.8l1.5 5.6v3.3a1 1 0 01-1 1H3.6a1 1 0 01-1-1V9.2z" />
          <path d="M2.6 9.2h3.1l1 1.6h2.6l1-1.6h3.1" />
        </>
      );
    case "lightbulb":
      return (
        <>
          <path d="M6 11.2h4M6.5 13.4h3" />
          <path d="M5.6 11.2c0-1.1-.7-1.9-1.3-2.6a4.4 4.4 0 117.4 0c-.6.7-1.3 1.5-1.3 2.6" />
        </>
      );
    case "list":
      return (
        <>
          <path d="M5.6 4.2h7.8M5.6 8h7.8M5.6 11.8h7.8" />
          <circle cx="3.1" cy="4.2" r="0.7" fill="currentColor" stroke="none" />
          <circle cx="3.1" cy="8" r="0.7" fill="currentColor" stroke="none" />
          <circle cx="3.1" cy="11.8" r="0.7" fill="currentColor" stroke="none" />
        </>
      );
    case "lock":
      return (
        <>
          <rect x="3.2" y="7.2" width="9.6" height="6.4" rx="1.4" />
          <path d="M5.4 7.2V5.3a2.6 2.6 0 015.2 0v1.9" />
        </>
      );
    case "mail":
      return (
        <>
          <rect x="2.2" y="3.5" width="11.6" height="9" rx="1.4" />
          <path d="M2.6 4.3L8 8.6l5.4-4.3" />
        </>
      );
    case "music":
      return (
        <>
          <path d="M6.2 11.6V4.2l6.6-1.4v7.4" />
          <circle cx="4.6" cy="11.8" r="1.6" />
          <circle cx="11.2" cy="10.4" r="1.6" />
        </>
      );
    case "pen":
      return (
        <>
          <path d="M10.7 2.8l2.5 2.5-7.4 7.4-3.1.6.6-3.1 7.4-7.4z" />
          <path d="M9.1 4.4l2.5 2.5" />
        </>
      );
    case "pin":
      return (
        <>
          <path d="M6.2 2.6h3.6l-.7 3.8 2.1 2.1v1.1H4.8V8.5l2.1-2.1-.7-3.8z" />
          <path d="M8 9.6v4" />
        </>
      );
    case "rocket":
      return (
        <>
          <path d="M9.8 6.2c2.1-2.1 3.4-3.4 3.4-3.4s0 1.3-1.2 3.4c-.7 1.3-1.8 2.6-3.1 3.7L6.1 7.1c1.1-1.3 2.4-2.4 3.7-3.1z" />
          <path d="M6.1 7.1L3.6 7.4 2.4 9.2l2.6.5M8.9 9.9l-.3 2.5-1.8 1.2-.5-2.6" />
          <path d="M3.2 12.8l1.6-1.6" />
        </>
      );
    case "sparkles":
      return (
        <>
          <path d="M8 2.2l1.1 3.2 3.2 1.1-3.2 1.1L8 10.8 6.9 7.6 3.7 6.5l3.2-1.1L8 2.2z" />
          <path d="M12.4 10.4l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5.5-1.4z" />
        </>
      );
    case "star":
      return (
        <path d="M8 2.3l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11l-3.4 1.8.7-3.8-2.8-2.7 3.8-.5L8 2.3z" />
      );
    case "target":
      return (
        <>
          <circle cx="8" cy="8" r="5.6" />
          <circle cx="8" cy="8" r="3" />
          <circle cx="8" cy="8" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case "users":
      return (
        <>
          <circle cx="6.2" cy="5.5" r="2" />
          <path d="M2.4 12.8a3.8 3.8 0 017.6 0" />
          <circle cx="11.2" cy="6.2" r="1.5" />
          <path d="M10.8 12.8h2.8a2.8 2.8 0 00-2.4-2.8" />
        </>
      );
    case "wallet":
      return (
        <>
          <path d="M2.4 4.8a1.4 1.4 0 011.4-1.4h8a1.4 1.4 0 011.4 1.4v6.8a1.4 1.4 0 01-1.4 1.4h-8a1.4 1.4 0 01-1.4-1.4V4.8z" />
          <path d="M13.2 6.8h-2.8a1.4 1.4 0 000 2.8h2.8" />
        </>
      );
  }
}

export function PageIcon({
  icon,
  size = 15,
  showDefault = false,
  className = "",
}: PageIconProps) {
  const builtInId = svgIconId(icon);
  const extra = className ? ` ${className}` : "";

  if (builtInId) {
    return (
      <span
        className={`page-icon page-icon-svg${extra}`}
        style={{ width: `${size}px`, height: `${size}px` }}
        aria-hidden="true"
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {renderBuiltInSvgPaths(builtInId)}
        </svg>
      </span>
    );
  }

  if (typeof icon === "string" && icon.trim().length > 0) {
    return (
      <span
        className={`page-icon page-icon-emoji${extra}`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          fontSize: `${Math.max(12, size - 1)}px`,
        }}
        aria-hidden="true"
      >
        {icon}
      </span>
    );
  }

  if (showDefault) {
    return (
      <span
        className={`page-icon page-icon-default${extra}`}
        style={{ width: `${size}px`, height: `${size}px` }}
        aria-hidden="true"
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 2.3h5.2L12.5 5.6v8.1a.9.9 0 01-.9.9H4a.9.9 0 01-.9-.9V3.2a.9.9 0 01.9-.9z" />
          <path d="M9.1 2.3v3.4h3.4" />
          <path d="M5.4 8.2h5.2M5.4 10.8h3.6" />
        </svg>
      </span>
    );
  }

  return null;
}
