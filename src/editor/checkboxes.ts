import {
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { parseListItem, type TextState } from "./lists";

export interface Checkbox {
  from: number;
  to: number;
  checked: boolean;
  textFrom: number;
  textTo: number;
}

export interface CheckboxWidgetRange {
  from: number;
  to: number;
  boxFrom: number;
  checked: boolean;
}

/** Replacement range for rendering a checkbox widget on a single line.
 *  Bullet checkboxes replace `- [ ]` from the bullet marker so they render cleanly as `☐ task`;
 *  numbered checkboxes replace only `[ ]` so `1. ☐ task` keeps its number. */
export function checkboxWidgetRange(
  lineFrom: number,
  lineText: string,
): CheckboxWidgetRange | null {
  const item = parseListItem(lineText);
  if (!item || item.checkbox === null) return null;

  const boxFrom = lineFrom + item.indent + item.marker.length + 1;
  const to = boxFrom + 3;
  const from = item.number === null ? lineFrom + item.indent : boxFrom;
  return {
    from,
    to,
    boxFrom,
    checked: item.checkbox !== "[ ]",
  };
}

const doneMarkDeco = Decoration.mark({ class: "md-done" });

function findCheckboxesInRanges(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  ranges: readonly { from: number; to: number }[],
): Checkbox[] {
  const doc = state.doc;
  const codeLines = new Set<number>();

  for (const range of ranges) {
    const rangeFrom = Math.max(0, Math.min(range.from, doc.length));
    const rangeTo = Math.max(rangeFrom, Math.min(range.to, doc.length));

    tree.iterate({
      from: rangeFrom,
      to: rangeTo,
      enter(node) {
        if (node.name !== "FencedCode" && node.name !== "CodeBlock") return;
        const nodeEnd =
          node.to > node.from && doc.lineAt(node.to).from === node.to
            ? node.to - 1
            : node.to;
        const clampedFrom = Math.max(node.from, rangeFrom);
        const clampedTo = Math.min(nodeEnd, rangeTo);
        if (clampedFrom <= clampedTo) {
          const firstLine = doc.lineAt(clampedFrom).number;
          const lastLine = doc.lineAt(clampedTo).number;
          for (let ln = firstLine; ln <= lastLine; ln++) {
            codeLines.add(ln);
          }
        }
      },
    });
  }

  const seenLines = new Set<number>();
  const boxes: Checkbox[] = [];

  for (const range of ranges) {
    const rangeFrom = Math.max(0, Math.min(range.from, doc.length));
    const rangeTo = Math.max(rangeFrom, Math.min(range.to, doc.length));
    const firstLine = doc.lineAt(rangeFrom).number;
    const lastLine = doc.lineAt(rangeTo).number;

    for (let ln = firstLine; ln <= lastLine; ln++) {
      if (seenLines.has(ln) || codeLines.has(ln)) continue;
      seenLines.add(ln);

      const lineObj = doc.line(ln);
      const item = parseListItem(lineObj.text);
      if (!item || item.checkbox === null) continue;

      const boxCol = item.indent + item.marker.length + 1;
      const from = lineObj.from + boxCol;
      const to = from + 3;
      boxes.push({
        from,
        to,
        checked: item.checkbox !== "[ ]",
        textFrom: lineObj.from + item.contentStart,
        textTo: lineObj.to,
      });
    }
  }

  boxes.sort((a, b) => a.from - b.from);
  return boxes;
}

/** Every list item with a box (parseListItem), except inside fenced or indented code blocks (syntax tree). */
export function findCheckboxes(state: EditorState): Checkbox[] {
  const tree =
    ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
  return findCheckboxesInRanges(state, tree, [
    { from: 0, to: state.doc.length },
  ]);
}

function lineBounds(doc: string): { lines: string[]; starts: number[] } {
  const lines = doc.split("\n");
  const starts: number[] = new Array(lines.length);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    starts[i] = offset;
    offset += lines[i].length + 1;
  }
  return { lines, starts };
}

function lineIndexAt(starts: number[], pos: number): { line: number; col: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo, col: pos - starts[lo] };
}

/** Lines touched by the selection that have a box: if any is unticked, tick them all ("[x]"), else untick them all.
 *  Selection unchanged. null if no such line. */
export function toggleCheckboxes(s: TextState): TextState | null {
  const { lines, starts } = lineBounds(s.doc);
  const fromLC = lineIndexAt(starts, s.from);
  const toLC = lineIndexAt(starts, s.to);

  const firstLine = fromLC.line;
  let lastLine = toLC.line;
  if (s.to > s.from && toLC.col === 0 && lastLine > firstLine) {
    lastLine--;
  }

  const targets: { line: number; boxCol: number; checked: boolean }[] = [];
  for (let i = firstLine; i <= lastLine; i++) {
    const item = parseListItem(lines[i]);
    if (!item || item.checkbox === null) continue;
    targets.push({
      line: i,
      boxCol: item.indent + item.marker.length + 1,
      checked: item.checkbox !== "[ ]",
    });
  }

  if (targets.length === 0) return null;

  const shouldCheck = targets.some((t) => !t.checked);
  const nextBox = shouldCheck ? "[x]" : "[ ]";

  for (const t of targets) {
    const line = lines[t.line];
    lines[t.line] =
      line.slice(0, t.boxCol) + nextBox + line.slice(t.boxCol + 3);
  }

  return {
    doc: lines.join("\n"),
    from: s.from,
    to: s.to,
  };
}

class CheckboxWidget extends WidgetType {
  readonly checked: boolean;

  constructor(checked: boolean) {
    super();
    this.checked = checked;
  }

  eq(other: CheckboxWidget): boolean {
    return this.checked === other.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "md-checkbox";
    input.checked = this.checked;
    input.tabIndex = -1;
    input.setAttribute("aria-label", "Toggle task");

    let touchStartX = 0;
    let touchStartY = 0;

    const toggle = () => {
      const pos = view.posAtDOM(input);
      const line = view.state.doc.lineAt(pos);
      const range = checkboxWidgetRange(line.from, line.text);
      if (!range) return;
      const slice = view.state.doc.sliceString(range.boxFrom, range.boxFrom + 3);
      if (slice !== "[ ]" && slice !== "[x]" && slice !== "[X]") return;
      const nextChar = slice === "[ ]" ? "x" : " ";
      view.dispatch({
        changes: {
          from: range.boxFrom + 1,
          to: range.boxFrom + 2,
          insert: nextChar,
        },
        userEvent: "input",
        annotations: isolateHistory.of("full"),
      });
    };

    input.addEventListener("mousedown", (e) => {
      // Prevent focus change and cursor movement inside CodeMirror
      e.preventDefault();
      e.stopPropagation();
    });

    input.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
        e.stopPropagation();
      },
      { passive: true },
    );

    input.addEventListener("touchend", (e) => {
      e.stopPropagation();
      if (e.changedTouches.length !== 1) return;
      const dx = Math.abs(e.changedTouches[0].clientX - touchStartX);
      const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);
      if (dx < 10 && dy < 10) {
        // Prevent WebView from focusing contenteditable / opening Android keyboard
        e.preventDefault();
        toggle();
      }
    });

    input.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    });

    return input;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.type === "mousedown" ||
      event.type === "mouseup" ||
      event.type === "pointerdown" ||
      event.type === "pointerup" ||
      event.type === "touchstart" ||
      event.type === "touchend" ||
      event.type === "click"
    );
  }
}

function buildCheckboxDecorations(view: EditorView): DecorationSet {
  const ranges = view.visibleRanges;
  if (ranges.length === 0) return Decoration.none;

  let maxTo = 0;
  for (const r of ranges) {
    if (r.to > maxTo) maxTo = r.to;
  }

  const tree =
    ensureSyntaxTree(view.state, maxTo, 50) ?? syntaxTree(view.state);
  const boxes = findCheckboxesInRanges(view.state, tree, ranges);

  const decos: Range<Decoration>[] = [];
  for (const cb of boxes) {
    const lineObj = view.state.doc.lineAt(cb.from);
    const widgetRange = checkboxWidgetRange(lineObj.from, lineObj.text);
    const replaceFrom = widgetRange ? widgetRange.from : cb.from;
    const replaceTo = widgetRange ? widgetRange.to : cb.to;
    decos.push(
      Decoration.replace({ widget: new CheckboxWidget(cb.checked) }).range(
        replaceFrom,
        replaceTo,
      ),
    );
    if (cb.checked && cb.textFrom < cb.textTo) {
      decos.push(doneMarkDeco.range(cb.textFrom, cb.textTo));
    }
  }

  return Decoration.set(decos, true);
}

/** CodeMirror extension rendering interactive checkboxes, md-done styling, and Ctrl+Enter toggling. */
export function checkboxExtension(): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildCheckboxDecorations(view);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = buildCheckboxDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );

  return [plugin];
}
