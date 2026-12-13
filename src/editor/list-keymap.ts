import { EditorState, type Extension, Prec, type Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  listBackspace,
  listEnter,
  listIndent,
  listOutdent,
  type TextState,
} from "./lists";

const DEFAULT_UNIT = "\t";

export function minimalChange(
  oldDoc: string,
  newDoc: string,
): { from: number; to: number; insert: string } | null {
  if (oldDoc === newDoc) return null;

  let prefix = 0;
  const minLen = Math.min(oldDoc.length, newDoc.length);
  while (
    prefix < minLen &&
    oldDoc.charCodeAt(prefix) === newDoc.charCodeAt(prefix)
  ) {
    prefix++;
  }

  let oldEnd = oldDoc.length;
  let newEnd = newDoc.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldDoc.charCodeAt(oldEnd - 1) === newDoc.charCodeAt(newEnd - 1)
  ) {
    oldEnd--;
    newEnd--;
  }

  return {
    from: prefix,
    to: oldEnd,
    insert: newDoc.slice(prefix, newEnd),
  };
}

export function currentTextState(view: EditorView): {
  state: TextState;
  reversed: boolean;
} {
  const main = view.state.selection.main;
  return {
    state: {
      doc: view.state.doc.toString(),
      from: main.from,
      to: main.to,
    },
    reversed: main.anchor > main.head,
  };
}

export function dispatchTextState(
  view: EditorView,
  oldDoc: string,
  next: TextState,
  reversed: boolean,
  userEvent: string,
): void {
  const change = minimalChange(oldDoc, next.doc);
  const main = view.state.selection.main;
  if (!change && next.from === main.from && next.to === main.to) return;

  const selection = reversed
    ? { anchor: next.to, head: next.from }
    : { anchor: next.from, head: next.to };

  view.dispatch({
    changes: change ?? undefined,
    selection,
    scrollIntoView: true,
    userEvent,
    annotations: isolateHistory.of("full"),
  });
}

function runListOp(
  view: EditorView,
  op: (s: TextState, unit: string) => TextState | null,
  unit: string,
  userEvent: string,
): boolean {
  const { state, reversed } = currentTextState(view);
  const next = op(state, unit);
  if (!next) return false;
  dispatchTextState(view, state.doc, next, reversed, userEvent);
  return true;
}

const INDENTED_LIST_LINE_RE = /^([ \t]+)(?:[-*+]|\d+[.)]) /;
const EXTRA_INDENT_PER_LEVEL_PX = 14;
const indentDecoCache = new Map<number, Decoration>();

function listIndentDeco(extraPx: number): Decoration {
  let deco = indentDecoCache.get(extraPx);
  if (!deco) {
    deco = Decoration.line({
      class: "md-list-indented",
      attributes: { style: `--list-extra-indent: ${extraPx}px` },
    });
    indentDecoCache.set(extraPx, deco);
  }
  return deco;
}

function buildListIndentDecorations(
  view: EditorView,
  indentSize: number,
): DecorationSet {
  const ranges = view.visibleRanges;
  if (ranges.length === 0) return Decoration.none;

  const decos: Range<Decoration>[] = [];
  const seen = new Set<number>();
  const doc = view.state.doc;

  for (const range of ranges) {
    const startLine = doc.lineAt(range.from).number;
    const endLine = doc.lineAt(range.to).number;
    for (let ln = startLine; ln <= endLine; ln++) {
      if (seen.has(ln)) continue;
      seen.add(ln);
      const line = doc.line(ln);
      const m = INDENTED_LIST_LINE_RE.exec(line.text);
      if (!m) continue;
      let spaces = 0;
      for (const ch of m[1]) {
        spaces += ch === "\t" ? indentSize : 1;
      }
      const level = spaces / indentSize;
      if (level <= 0) continue;
      const extraPx = Math.round(level * EXTRA_INDENT_PER_LEVEL_PX);
      decos.push(listIndentDeco(extraPx).range(line.from));
    }
  }

  return Decoration.set(decos, true);
}

/** Display-only extra indentation for nested list items so levels read clearly without altering the file. */
function listIndentVisualPlugin(indentSize: number): Extension {
  const unit = Math.max(1, indentSize);
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildListIndentDecorations(view, unit);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildListIndentDecorations(update.view, unit);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );
}

/** CodeMirror extension for list Enter, Tab, Shift+Tab, Backspace, and Android IME support. */
export function listEditingExtension(
  unit: string = DEFAULT_UNIT,
  tabSize: number = 2,
): Extension {
  const listKeymap = Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: (view) => runListOp(view, listEnter, unit, "input"),
      },
      {
        key: "Tab",
        run: (view) => {
          runListOp(view, listIndent, unit, "input.indent");
          return true;
        },
      },
      {
        key: "Shift-Tab",
        run: (view) => {
          runListOp(view, listOutdent, unit, "input.outdent");
          return true;
        },
      },
      {
        key: "Backspace",
        run: (view) => runListOp(view, listBackspace, unit, "delete.backward"),
      },
    ]),
  );

  // Android soft keyboards (IME) often deliver Enter / Backspace through beforeinput
  // or inputHandler rather than keydown with key === "Enter" / "Backspace".
  const imeBeforeInput = EditorView.domEventHandlers({
    beforeinput(event, view) {
      if (view.composing) return false;

      if (
        event.inputType === "insertParagraph" ||
        event.inputType === "insertLineBreak"
      ) {
        if (runListOp(view, listEnter, unit, "input")) {
          event.preventDefault();
          return true;
        }
      } else if (event.inputType === "deleteContentBackward") {
        if (runListOp(view, listBackspace, unit, "delete.backward")) {
          event.preventDefault();
          return true;
        }
      }

      return false;
    },
  });

  const imeNewlineInput = EditorView.inputHandler.of((view, from, to, text) => {
    if (view.composing) return false;
    if (text !== "\n" || from !== to) return false;

    const doc = view.state.doc.toString();
    const next = listEnter({ doc, from, to }, unit);
    if (!next) return false;

    dispatchTextState(view, doc, next, false, "input");
    return true;
  });

  return [
    EditorState.tabSize.of(tabSize),
    listKeymap,
    imeBeforeInput,
    imeNewlineInput,
    listIndentVisualPlugin(tabSize),
  ];
}
