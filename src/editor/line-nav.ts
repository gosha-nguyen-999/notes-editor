import {
  EditorSelection,
  type EditorState,
  type Extension,
  Prec,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { parseListItem } from "./lists";
import { isOpen } from "./toggles";
import { toggleField } from "./toggles-extension";

const SUMMARY_LINE_RE = /^([ \t]*<summary>)(.*)(<\/summary>[ \t]*)$/i;
const ATX_HEADING_PREFIX_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const BLOCKQUOTE_PREFIX_RE = /^(?:[ \t]*>[ \t]?)+/;
const LEADING_WS_RE = /^[ \t]*/;

export interface EditableLineBounds {
  /** Logical start of the line (or toggle summary text start). */
  lineFrom: number;
  /** Logical end of the line (or toggle summary text end). */
  lineTo: number;
  /** Start of editable content on this line (after heading `# `, checkbox `- [ ] `, bullet `- `, indent, or `<summary>`). */
  contentStart: number;
  /** End of editable content on this line (before `</summary>` on toggles, else `lineTo`). */
  contentEnd: number;
  /** True when the prefix before `contentStart` is a hidden marker or widget (heading, checkbox, toggle) that Home should never cross. */
  hardStart: boolean;
  /** True when this line is inside a fenced or indented code block. */
  inCodeBlock: boolean;
}

function isInCodeBlock(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  let node = tree.resolveInner(pos, 1);
  while (true) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") {
      return true;
    }
    if (!node.parent) return false;
    node = node.parent;
  }
}

/** Collects hidden inline markdown marker ranges (`**`, `*`, `~~`, `` ` ``) overlapping `[from, to]`. */
function hiddenInlineMarkerRanges(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  if (from >= to) return [];
  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state);
  const raw: { from: number; to: number }[] = [];

  tree.iterate({
    from,
    to,
    enter(node) {
      if (node.from >= node.to) return;
      if (
        node.name === "EmphasisMark" ||
        node.name === "StrikethroughMark" ||
        (node.name === "CodeMark" && node.node.parent?.name === "InlineCode")
      ) {
        const clampedFrom = Math.max(node.from, from);
        const clampedTo = Math.min(node.to, to);
        if (clampedFrom < clampedTo) {
          raw.push({ from: clampedFrom, to: clampedTo });
        }
      }
    },
  });

  raw.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: { from: number; to: number }[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (!last || r.from > last.to) {
      merged.push(r);
    } else if (r.to > last.to) {
      last.to = r.to;
    }
  }
  return merged;
}

/** Returns true iff every character in `[from, to)` is covered by hidden inline markers. */
function isOnlyHiddenInlineMarkers(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  if (from >= to) return true;
  const ranges = hiddenInlineMarkerRanges(state, from, to);
  let covered = from;
  for (const r of ranges) {
    if (r.from > covered) return false;
    if (r.to > covered) covered = r.to;
    if (covered >= to) return true;
  }
  return covered >= to;
}

/** Computes the editable start/end boundaries for the line containing `pos`. */
export function editableLineBounds(
  state: EditorState,
  pos: number,
): EditableLineBounds {
  const doc = state.doc;
  const clamped = Math.max(0, Math.min(pos, doc.length));
  const line = doc.lineAt(clamped);

  // 1. Toggle header (<details> / <summary>Title</summary>)
  const toggles = state.field(toggleField, false);
  if (toggles && toggles.toggles.length > 0) {
    for (const t of toggles.toggles) {
      if (t.summaryLine === line.number || t.detailsLine === line.number) {
        const summaryLine = doc.line(t.summaryLine);
        const sm = SUMMARY_LINE_RE.exec(summaryLine.text);
        if (sm) {
          const openTagEnd = summaryLine.from + sm[1].length;
          const closeTagStart = openTagEnd + sm[2].length;
          return {
            lineFrom: openTagEnd,
            lineTo: closeTagStart,
            contentStart: openTagEnd,
            contentEnd: closeTagStart,
            hardStart: true,
            inCodeBlock: false,
          };
        }
      }
      // If cursor somehow landed on a closed toggle's hidden body or </details>, clamp to its title
      const open = isOpen(t, toggles.peekedSummaryLines.has(t.summaryLine));
      if (!open && line.number > t.summaryLine && line.number <= t.closeLine) {
        const summaryLine = doc.line(t.summaryLine);
        const sm = SUMMARY_LINE_RE.exec(summaryLine.text);
        if (sm) {
          const openTagEnd = summaryLine.from + sm[1].length;
          const closeTagStart = openTagEnd + sm[2].length;
          return {
            lineFrom: openTagEnd,
            lineTo: closeTagStart,
            contentStart: openTagEnd,
            contentEnd: closeTagStart,
            hardStart: true,
            inCodeBlock: false,
          };
        }
      }
    }
  }

  // 2. Code block lines: standard indent-based smart Home, no Markdown prefix handling
  if (isInCodeBlock(state, line.from)) {
    const indent = LEADING_WS_RE.exec(line.text)?.[0].length ?? 0;
    return {
      lineFrom: line.from,
      lineTo: line.to,
      contentStart: line.from + indent,
      contentEnd: line.to,
      hardStart: false,
      inCodeBlock: true,
    };
  }

  // 3. ATX heading (`# Heading`): `# ` is hidden by md-style.ts, so Home must stay after it
  const headingMatch = ATX_HEADING_PREFIX_RE.exec(line.text);
  if (headingMatch) {
    const prefixEnd = line.from + headingMatch[0].length;
    return {
      lineFrom: prefixEnd,
      lineTo: line.to,
      contentStart: prefixEnd,
      contentEnd: line.to,
      hardStart: true,
      inCodeBlock: false,
    };
  }

  // 4. Checkbox or list item (`- [ ] task`, `\t- [ ] task`, `1. [ ] task`, `- item`, `1. item`)
  const listItem = parseListItem(line.text);
  if (listItem !== null) {
    const contentStart = line.from + listItem.contentStart;
    if (listItem.checkbox !== null) {
      return {
        lineFrom: contentStart,
        lineTo: line.to,
        contentStart,
        contentEnd: line.to,
        hardStart: true,
        inCodeBlock: false,
      };
    }
    return {
      lineFrom: line.from,
      lineTo: line.to,
      contentStart,
      contentEnd: line.to,
      hardStart: false,
      inCodeBlock: false,
    };
  }

  // 5. Blockquote (`> quote`)
  const quoteMatch = BLOCKQUOTE_PREFIX_RE.exec(line.text);
  if (quoteMatch) {
    return {
      lineFrom: line.from,
      lineTo: line.to,
      contentStart: line.from + quoteMatch[0].length,
      contentEnd: line.to,
      hardStart: false,
      inCodeBlock: false,
    };
  }

  // 6. Plain line (with optional leading whitespace)
  const indent = LEADING_WS_RE.exec(line.text)?.[0].length ?? 0;
  return {
    lineFrom: line.from,
    lineTo: line.to,
    contentStart: line.from + indent,
    contentEnd: line.to,
    hardStart: false,
    inCodeBlock: false,
  };
}

function computeLineBoundaryTarget(
  view: EditorView,
  head: number,
  forward: boolean,
): number {
  const state = view.state;
  const bounds = editableLineBounds(state, head);

  // Use CodeMirror's visual line boundary first so wrapped lines stop at the visual wrap edge
  const visual = view.moveToLineBoundary(
    EditorSelection.cursor(head),
    forward,
  );
  let vHead = visual.head;

  if (!forward) {
    if (vHead < bounds.lineFrom) {
      vHead = bounds.contentStart;
    }
    if (
      !bounds.inCodeBlock &&
      vHead > bounds.contentStart &&
      isOnlyHiddenInlineMarkers(state, bounds.contentStart, vHead)
    ) {
      vHead = bounds.contentStart;
    }

    // Visual wrap line 2+: first Home stops at visual line start; second Home goes to contentStart
    if (vHead > bounds.contentStart && vHead < head) {
      return vHead;
    }
    if (vHead === head && head > bounds.contentStart) {
      return bounds.contentStart;
    }

    // At or before contentStart (first visual line)
    if (bounds.hardStart) {
      return bounds.contentStart;
    }
    if (head > bounds.contentStart) {
      return bounds.contentStart;
    }
    if (head === bounds.contentStart) {
      return bounds.lineFrom;
    }
    return bounds.contentStart;
  } else {
    if (vHead > bounds.contentEnd) {
      vHead = bounds.contentEnd;
    }
    if (
      !bounds.inCodeBlock &&
      vHead < bounds.contentEnd &&
      isOnlyHiddenInlineMarkers(state, vHead, bounds.contentEnd)
    ) {
      vHead = bounds.contentEnd;
    }

    // Visual wrap line before last: first End stops at visual line end; second End goes to contentEnd
    if (vHead < bounds.contentEnd && vHead > head) {
      return vHead;
    }
    return bounds.contentEnd;
  }
}

function moveLineBoundary(
  view: EditorView,
  forward: boolean,
  extend: boolean,
): boolean {
  const assoc = forward ? -1 : 1;
  const selection = view.state.changeByRange((range) => {
    const target = computeLineBoundaryTarget(view, range.head, forward);
    const nextRange = extend
      ? EditorSelection.range(range.anchor, target)
      : EditorSelection.cursor(target, assoc);
    return { range: nextRange };
  }).selection;

  view.dispatch({
    selection,
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

function computeDocBoundaryTarget(
  state: EditorState,
  forward: boolean,
): number {
  if (!forward) {
    const bounds = editableLineBounds(state, 0);
    return bounds.hardStart ? bounds.contentStart : 0;
  }

  const endPos = state.doc.length;
  const toggles = state.field(toggleField, false);
  if (toggles && toggles.toggles.length > 0 && endPos > 0) {
    const lastLine = state.doc.lineAt(endPos);
    for (const t of toggles.toggles) {
      if (t.closeLine === lastLine.number) {
        const open = isOpen(t, toggles.peekedSummaryLines.has(t.summaryLine));
        if (!open) {
          const summaryLine = state.doc.line(t.summaryLine);
          const sm = SUMMARY_LINE_RE.exec(summaryLine.text);
          if (sm) {
            return summaryLine.from + sm[1].length + sm[2].length;
          }
        } else if (lastLine.number > 1) {
          return state.doc.line(lastLine.number - 1).to;
        }
      }
    }
  }
  return endPos;
}

function moveDocBoundary(
  view: EditorView,
  forward: boolean,
  extend: boolean,
): boolean {
  const target = computeDocBoundaryTarget(view.state, forward);
  const assoc = forward ? -1 : 1;
  const selection = view.state.changeByRange((range) => ({
    range: extend
      ? EditorSelection.range(range.anchor, target)
      : EditorSelection.cursor(target, assoc),
  })).selection;

  view.dispatch({
    selection,
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

/** Smart Home/End/Ctrl+Home/Ctrl+End navigation that respects hidden Markdown markers, checkboxes, lists, and toggles. */
export function lineNavExtension(): Extension {
  return Prec.high(
    keymap.of([
      {
        key: "Home",
        run: (view) => moveLineBoundary(view, false, false),
        shift: (view) => moveLineBoundary(view, false, true),
        preventDefault: true,
      },
      {
        key: "End",
        run: (view) => moveLineBoundary(view, true, false),
        shift: (view) => moveLineBoundary(view, true, true),
        preventDefault: true,
      },
      {
        key: "Mod-Home",
        run: (view) => moveDocBoundary(view, false, false),
        shift: (view) => moveDocBoundary(view, false, true),
        preventDefault: true,
      },
      {
        key: "Mod-End",
        run: (view) => moveDocBoundary(view, true, false),
        shift: (view) => moveDocBoundary(view, true, true),
        preventDefault: true,
      },
    ]),
  );
}
