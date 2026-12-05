import { type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  insertDate,
  moveItem,
  setHeading,
  setListType,
  toggleInline,
} from "./format";
import { currentTextState, dispatchTextState } from "./list-keymap";
import type { TextState } from "./lists";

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

/** High-precedence formatting & list-move shortcuts using event.code for keyboard-layout safety (US + Vietnamese). */
export function formatShortcutsExtension(): Extension {
  return Prec.high(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (view.composing) return false;

        const mod = event.ctrlKey || event.metaKey;
        const alt = event.altKey;
        const shift = event.shiftKey;
        const code = event.code;

        // Ctrl+B / Ctrl+I
        if (mod && !alt && !shift) {
          if (code === "KeyB") {
            applyFormat(view, (s) => toggleInline(s, "**"), "input");
            event.preventDefault();
            return true;
          }
          if (code === "KeyI") {
            applyFormat(view, (s) => toggleInline(s, "*"), "input");
            event.preventDefault();
            return true;
          }
          return false;
        }

        // Ctrl+Shift+X / 7 / 8 / 9
        if (mod && !alt && shift) {
          if (code === "KeyX") {
            applyFormat(view, (s) => toggleInline(s, "~~"), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit7") {
            applyFormat(view, (s) => setListType(s, "number"), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit8") {
            applyFormat(view, (s) => setListType(s, "bullet"), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit9") {
            applyFormat(view, (s) => setListType(s, "check"), "input");
            event.preventDefault();
            return true;
          }
          return false;
        }

        // Ctrl+Alt+0 / 1 / 2 / 3
        if (mod && alt && !shift) {
          if (code === "Digit0") {
            applyFormat(view, (s) => setHeading(s, 0), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit1") {
            applyFormat(view, (s) => setHeading(s, 1), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit2") {
            applyFormat(view, (s) => setHeading(s, 2), "input");
            event.preventDefault();
            return true;
          }
          if (code === "Digit3") {
            applyFormat(view, (s) => setHeading(s, 3), "input");
            event.preventDefault();
            return true;
          }
          return false;
        }

        // Alt+D, Alt+ArrowUp, Alt+ArrowDown
        if (!mod && alt && !shift) {
          if (code === "KeyD") {
            applyFormat(view, (s) => insertDate(s, new Date()), "input");
            event.preventDefault();
            return true;
          }
          if (code === "ArrowUp") {
            if (applyFormat(view, (s) => moveItem(s, -1), "move")) {
              event.preventDefault();
              return true;
            }
            return false;
          }
          if (code === "ArrowDown") {
            if (applyFormat(view, (s) => moveItem(s, 1), "move")) {
              event.preventDefault();
              return true;
            }
            return false;
          }
        }

        return false;
      },
    }),
  );
}
