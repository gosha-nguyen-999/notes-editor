import { parseListItem, type TextState } from "./lists";
import { findToggles } from "./toggles";

export const TOOLBAR_ITEMS = [
  "outdent",
  "indent",
  "checkbox",
  "bold",
  "link",
  "toggle",
  "undo",
] as const;

export type ToolbarItem = (typeof TOOLBAR_ITEMS)[number];

export interface ToolbarState {
  inList: boolean;
  canOutdent: boolean;
  isCheck: boolean;
  inBold: boolean;
  inToggleTitle: boolean;
}

function isEscaped(line: string, pos: number): boolean {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && line[i] === "\\"; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function isSelectionInBoldOnLine(
  line: string,
  relFrom: number,
  relTo: number,
): boolean {
  let i = 0;
  while (i < line.length - 1) {
    if (line[i] === "*" && line[i + 1] === "*" && !isEscaped(line, i)) {
      const openEnd = i + 2;
      let j = openEnd;
      let closeStart = -1;
      while (j < line.length - 1) {
        if (line[j] === "*" && line[j + 1] === "*" && !isEscaped(line, j)) {
          // If there are 3+ stars at the end (e.g. ***bold***), pair with the outermost **
          let runEnd = j + 2;
          while (runEnd < line.length && line[runEnd] === "*") {
            runEnd++;
          }
          closeStart = runEnd - 2;
          break;
        }
        j++;
      }
      if (closeStart === -1) {
        return false;
      }
      if (relFrom >= openEnd && relTo <= closeStart) {
        return true;
      }
      i = closeStart + 2;
    } else {
      i++;
    }
  }
  return false;
}

export function toolbarState(s: TextState): ToolbarState {
  const from = Math.max(0, Math.min(s.from, s.doc.length));
  const to = Math.max(from, Math.min(s.to, s.doc.length));

  const lineStart =
    from === 0 ? 0 : s.doc.lastIndexOf("\n", from - 1) + 1;
  const nextNl = s.doc.indexOf("\n", lineStart);
  const lineEnd = nextNl === -1 ? s.doc.length : nextNl;
  const lineText = s.doc.slice(lineStart, lineEnd);

  const item = parseListItem(lineText);
  const inList = item !== null;
  const canOutdent = item !== null && item.indent > 0;
  const isCheck = item !== null && item.checkbox !== null;

  const inBold =
    to <= lineEnd &&
    isSelectionInBoldOnLine(lineText, from - lineStart, to - lineStart);

  let lineNumber = 1;
  for (let i = 0; i < lineStart; i++) {
    if (s.doc.charCodeAt(i) === 10) {
      lineNumber++;
    }
  }
  const inToggleTitle = findToggles(s.doc).some(
    (t) => t.summaryLine === lineNumber,
  );

  return {
    inList,
    canOutdent,
    isCheck,
    inBold,
    inToggleTitle,
  };
}

/** CSS px of the window covered by the keyboard: window height − visualViewport height − its offsetTop, at least 0, rounded. */
export function keyboardInset(
  windowHeight: number,
  viewportHeight: number,
  viewportOffsetTop: number,
): number {
  return Math.max(
    0,
    Math.round(windowHeight - viewportHeight - viewportOffsetTop),
  );
}
