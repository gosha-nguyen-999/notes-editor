import { type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { keyFromKeyboardEvent } from "../core/shortcuts";
import { toggleCheckboxes } from "./checkboxes";
import {
  insertDate,
  moveItem,
  setHeading,
  setListType,
  toggleInline,
} from "./format";
import { openLinkFormForSelection } from "./links-extension";
import {
  currentTextState,
  dispatchTextState,
  minimalChange,
} from "./list-keymap";
import type { TextState } from "./lists";
import { runPlainTextPaste } from "./paste-extension";
import { runWrapInToggle } from "./toggles-extension";

function applyFormat(
  view: EditorView,
  fn: (s: TextState) => TextState | null,
  userEvent: string,
): boolean {
  const { state, reversed } = currentTextState(view);
  const next = fn(state);
  if (next === null) return false;
  dispatchTextState(view, state.doc, next, reversed, userEvent);
  return true;
}

function runToggleCheckboxes(view: EditorView): void {
  const main = view.state.selection.main;
  const oldDoc = view.state.doc.toString();
  const next = toggleCheckboxes({
    doc: oldDoc,
    from: main.from,
    to: main.to,
  });
  if (next) {
    const change = minimalChange(oldDoc, next.doc);
    if (change) {
      view.dispatch({
        changes: change,
        selection: { anchor: main.anchor, head: main.head },
        userEvent: "input",
        annotations: isolateHistory.of("full"),
      });
    }
  }
}

/** High-precedence unified editor shortcut handler driven by the resolved shortcut table. */
export function formatShortcutsExtension(
  getByKey: () => ReadonlyMap<string, string>,
): Extension {
  return Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (view.composing) return false;
        const key = keyFromKeyboardEvent(event);
        if (key === null) return false;

        const command = getByKey().get(key);
        if (!command) return false;

        switch (command) {
          case "bold":
            applyFormat(view, (s) => toggleInline(s, "**"), "input");
            event.preventDefault();
            return true;
          case "italic":
            applyFormat(view, (s) => toggleInline(s, "*"), "input");
            event.preventDefault();
            return true;
          case "strike":
            applyFormat(view, (s) => toggleInline(s, "~~"), "input");
            event.preventDefault();
            return true;
          case "link":
            openLinkFormForSelection(view);
            event.preventDefault();
            return true;
          case "checkbox":
            runToggleCheckboxes(view);
            event.preventDefault();
            return true;
          case "heading1":
            applyFormat(view, (s) => setHeading(s, 1), "input");
            event.preventDefault();
            return true;
          case "heading2":
            applyFormat(view, (s) => setHeading(s, 2), "input");
            event.preventDefault();
            return true;
          case "heading3":
            applyFormat(view, (s) => setHeading(s, 3), "input");
            event.preventDefault();
            return true;
          case "normalText":
            applyFormat(view, (s) => setHeading(s, 0), "input");
            event.preventDefault();
            return true;
          case "numberedList":
            applyFormat(view, (s) => setListType(s, "number"), "input");
            event.preventDefault();
            return true;
          case "bulletList":
            applyFormat(view, (s) => setListType(s, "bullet"), "input");
            event.preventDefault();
            return true;
          case "checkboxList":
            applyFormat(view, (s) => setListType(s, "check"), "input");
            event.preventDefault();
            return true;
          case "toggle":
            runWrapInToggle(view);
            event.preventDefault();
            return true;
          case "insertDate":
            applyFormat(view, (s) => insertDate(s, new Date()), "input");
            event.preventDefault();
            return true;
          case "moveUp":
            if (applyFormat(view, (s) => moveItem(s, -1), "move")) {
              event.preventDefault();
              return true;
            }
            return false;
          case "moveDown":
            if (applyFormat(view, (s) => moveItem(s, 1), "move")) {
              event.preventDefault();
              return true;
            }
            return false;
          case "pastePlain":
            runPlainTextPaste(view);
            event.preventDefault();
            return true;
          default:
            return false;
        }
      },
    }),
  );
}
