import {
  type EditorState,
  type Extension,
  Prec,
  type StateEffect,
  type Text,
} from "@codemirror/state";
import {
  type BlockInfo,
  EditorView,
  gutter,
  GutterMarker,
  keymap,
  ViewPlugin,
} from "@codemirror/view";
import {
  codeFolding,
  foldEffect,
  foldedRanges,
  foldKeymap,
  foldService,
  unfoldEffect,
} from "@codemirror/language";
import type { FoldKey } from "../core/fold-state";
import { foldRangeAt, makeFoldKeys, resolveFoldKeys } from "./folding";
import { findToggles } from "./toggles";

const docTextCache = new WeakMap<Text, string>();
const toggleLinesCache = new WeakMap<Text, Set<number>>();

function docText(doc: Text): string {
  let text = docTextCache.get(doc);
  if (text === undefined) {
    text = doc.toString();
    docTextCache.set(doc, text);
  }
  return text;
}

function toggleStructureLines(doc: Text): Set<number> {
  let set = toggleLinesCache.get(doc);
  if (set === undefined) {
    set = new Set<number>();
    for (const t of findToggles(docText(doc))) {
      for (let ln = t.detailsLine; ln <= t.summaryLine; ln++) {
        set.add(ln);
      }
      set.add(t.closeLine);
    }
    toggleLinesCache.set(doc, set);
  }
  return set;
}

function foldedRangeStartingOnLine(
  state: EditorState,
  lineFrom: number,
  lineTo: number,
): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  foldedRanges(state).between(lineFrom, lineTo, (from, to) => {
    if (found === null && from >= lineFrom && from <= lineTo) {
      found = { from, to };
    }
  });
  return found;
}

const ATX_HEADING_RE = /^(#{1,6})[ \t]+\S/;

function headingLevelOf(lineText: string): 0 | 1 | 2 | 3 {
  const m = ATX_HEADING_RE.exec(lineText);
  if (!m) return 0;
  const hashes = m[1].length;
  if (hashes === 1) return 1;
  if (hashes === 2) return 2;
  return 3;
}

class FoldArrowMarker extends GutterMarker {
  readonly lineNumber: number;
  readonly folded: boolean;
  readonly headingLevel: 0 | 1 | 2 | 3;

  constructor(
    lineNumber: number,
    folded: boolean,
    headingLevel: 0 | 1 | 2 | 3 = 0,
  ) {
    super();
    this.lineNumber = lineNumber;
    this.folded = folded;
    this.headingLevel = headingLevel;
  }

  eq(other: FoldArrowMarker): boolean {
    return (
      this.lineNumber === other.lineNumber &&
      this.folded === other.folded &&
      this.headingLevel === other.headingLevel
    );
  }

  toDOM(): HTMLElement {
    const el = document.createElement("span");
    const classes = ["cm-fold-arrow"];
    if (this.folded) classes.push("is-folded");
    if (this.headingLevel === 1) classes.push("is-h1");
    else if (this.headingLevel === 2) classes.push("is-h2");
    else if (this.headingLevel === 3) classes.push("is-h3");
    if (this.lineNumber === 1) classes.push("is-first-line");
    el.className = classes.join(" ");
    el.dataset.line = String(this.lineNumber);
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", this.folded ? "Unfold section" : "Fold section");
    el.textContent = this.folded ? "▸" : "▾";
    return el;
  }
}

function toggleFoldAtBlock(view: EditorView, line: BlockInfo): boolean {
  const docLine = view.state.doc.lineAt(line.from);
  const existing = foldedRangeStartingOnLine(
    view.state,
    docLine.from,
    docLine.to,
  );
  if (existing) {
    view.dispatch({ effects: unfoldEffect.of(existing) });
    return true;
  }
  const range = foldRangeAt(docText(view.state.doc), docLine.number);
  if (range) {
    view.dispatch({ effects: foldEffect.of(range) });
    return true;
  }
  return false;
}

/** Tracks the hovered editor line on desktop so only that line's fold arrow appears on hover. */
const hoverLinePlugin = ViewPlugin.fromClass(
  class {
    private view: EditorView;
    private hoveredLine: number | null = null;
    private onMove: (e: MouseEvent) => void;
    private onLeave: () => void;

    constructor(view: EditorView) {
      this.view = view;
      this.onMove = (e: MouseEvent) => {
        const height = e.clientY - view.documentTop;
        if (height < 0 || height > view.contentHeight) {
          this.setHovered(null);
          return;
        }
        const block = view.lineBlockAtHeight(height);
        const lineNum = view.state.doc.lineAt(block.from).number;
        this.setHovered(lineNum);
      };
      this.onLeave = () => {
        this.setHovered(null);
      };
      view.scrollDOM.addEventListener("mousemove", this.onMove);
      view.scrollDOM.addEventListener("mouseleave", this.onLeave);
    }

    private setHovered(next: number | null) {
      if (this.hoveredLine === next) return;
      if (this.hoveredLine !== null) {
        const prevEl = this.view.dom.querySelector(
          `.cm-fold-arrow[data-line="${this.hoveredLine}"]`,
        );
        prevEl?.classList.remove("is-hovered");
      }
      this.hoveredLine = next;
      if (next !== null) {
        const nextEl = this.view.dom.querySelector(
          `.cm-fold-arrow[data-line="${next}"]`,
        );
        nextEl?.classList.add("is-hovered");
      }
    }

    destroy() {
      this.view.scrollDOM.removeEventListener("mousemove", this.onMove);
      this.view.scrollDOM.removeEventListener("mouseleave", this.onLeave);
    }
  },
);

/** Extract FoldKey[] for all currently folded ranges in `state`. */
export function getFoldKeys(state: EditorState): FoldKey[] {
  const lines: number[] = [];
  const iter = foldedRanges(state).iter();
  while (iter.value !== null) {
    lines.push(state.doc.lineAt(iter.from).number);
    iter.next();
  }
  if (lines.length === 0) return [];
  return makeFoldKeys(docText(state.doc), lines);
}

/** Resolve saved FoldKey[] against `doc` and build foldEffect[] for every line that still has a fold range. */
export function buildFoldEffects(
  doc: string,
  keys: readonly FoldKey[],
): StateEffect<{ from: number; to: number }>[] {
  if (keys.length === 0) return [];
  const lines = resolveFoldKeys(doc, [...keys]);
  const effects: StateEffect<{ from: number; to: number }>[] = [];
  for (const line of lines) {
    const range = foldRangeAt(doc, line);
    if (range) {
      effects.push(foldEffect.of(range));
    }
  }
  return effects;
}

/** Build unfoldEffect[] for any folded ranges covering or overlapping `[from, to]`. */
export function unfoldEffectsForRange(
  state: EditorState,
  from: number,
  to: number,
): StateEffect<{ from: number; to: number }>[] {
  const effects: StateEffect<{ from: number; to: number }>[] = [];
  foldedRanges(state).between(from, to, (rFrom, rTo) => {
    effects.push(unfoldEffect.of({ from: rFrom, to: rTo }));
  });
  return effects;
}

/** CodeMirror folding extension: foldService, codeFolding placeholder, custom fold gutter, hover tracking, and foldKeymap. */
export function foldingExtension(): Extension {
  const service = Prec.high(
    foldService.of((state, lineStart) => {
      const lineNumber = state.doc.lineAt(lineStart).number;
      if (toggleStructureLines(state.doc).has(lineNumber)) return null;
      return foldRangeAt(docText(state.doc), lineNumber);
    }),
  );

  let touchStartX = 0;
  let touchStartY = 0;

  const customFoldGutter = gutter({
    class: "cm-foldGutter",
    lineMarker(view, line) {
      const docLine = view.state.doc.lineAt(line.from);
      if (toggleStructureLines(view.state.doc).has(docLine.number)) {
        return null;
      }
      const isFolded =
        foldedRangeStartingOnLine(view.state, docLine.from, docLine.to) !==
        null;
      const level = headingLevelOf(docLine.text);
      if (isFolded) {
        return new FoldArrowMarker(docLine.number, true, level);
      }
      const range = foldRangeAt(docText(view.state.doc), docLine.number);
      if (range !== null) {
        return new FoldArrowMarker(docLine.number, false, level);
      }
      return null;
    },
    lineMarkerChange(update) {
      return (
        update.docChanged ||
        foldedRanges(update.state) !== foldedRanges(update.startState)
      );
    },
    initialSpacer: () => new FoldArrowMarker(0, false),
    domEventHandlers: {
      mousedown(_view, _line, event) {
        const target = event.target as HTMLElement | null;
        if (target?.closest(".cm-fold-arrow")) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      touchstart(_view, _line, event) {
        const te = event as TouchEvent;
        if (te.touches.length === 1) {
          touchStartX = te.touches[0].clientX;
          touchStartY = te.touches[0].clientY;
        }
        return false;
      },
      touchend(view, line, event) {
        const target = event.target as HTMLElement | null;
        if (!target?.closest(".cm-fold-arrow")) return false;
        const te = event as TouchEvent;
        if (te.changedTouches.length !== 1) return false;
        const dx = Math.abs(te.changedTouches[0].clientX - touchStartX);
        const dy = Math.abs(te.changedTouches[0].clientY - touchStartY);
        if (dx < 10 && dy < 10) {
          event.preventDefault();
          return toggleFoldAtBlock(view, line);
        }
        return false;
      },
      click(view, line, event) {
        const target = event.target as HTMLElement | null;
        if (!target?.closest(".cm-fold-arrow")) return false;
        event.preventDefault();
        return toggleFoldAtBlock(view, line);
      },
    },
  });

  return [
    service,
    codeFolding({ placeholderText: "…" }),
    customFoldGutter,
    hoverLinePlugin,
    keymap.of(foldKeymap),
  ];
}
