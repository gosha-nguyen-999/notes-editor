import { type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  listBackspace,
  listEnter,
  listIndent,
  listOutdent,
  type TextState,
} from "./lists";

const DEFAULT_UNIT = "  ";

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

/** CodeMirror extension for list Enter, Tab, Shift+Tab, Backspace, and Android IME support. */
export function listEditingExtension(unit: string = DEFAULT_UNIT): Extension {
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

  return [listKeymap, imeBeforeInput, imeNewlineInput];
}
