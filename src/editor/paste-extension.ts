import { type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { readClipboardText } from "../platform/index";
import { pasteUrl } from "./links";
import { currentTextState, minimalChange } from "./list-keymap";
import { htmlToMarkdown, type HtmlNode } from "./paste-html";

function domNodeToHtmlNode(node: Node): HtmlNode | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return { type: "text", text: node.nodeValue ?? "" };
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    const attrs: Record<string, string> = {};
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      attrs[attr.name.toLowerCase()] = attr.value;
    }
    const children: HtmlNode[] = [];
    for (let child = el.firstChild; child; child = child.nextSibling) {
      const converted = domNodeToHtmlNode(child);
      if (converted) children.push(converted);
    }
    return {
      type: "element",
      tag: el.tagName.toLowerCase(),
      attrs,
      children,
    };
  }
  // Skip comments and all other node types
  return null;
}

/** Parse clipboard HTML off-DOM via DOMParser into pure HtmlNode[]. */
export function parseHtmlToNodes(html: string): HtmlNode[] {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const result: HtmlNode[] = [];
  for (let child = doc.body.firstChild; child; child = child.nextSibling) {
    const converted = domNodeToHtmlNode(child);
    if (converted) result.push(converted);
  }
  return result;
}

function insertPastedText(view: EditorView, text: string): void {
  const normalized = text.replace(/\r\n?/g, "\n");
  const main = view.state.selection.main;
  view.dispatch({
    changes: { from: main.from, to: main.to, insert: normalized },
    selection: { anchor: main.from + normalized.length },
    scrollIntoView: true,
    userEvent: "input.paste",
    annotations: isolateHistory.of("full"),
  });
}

/** CodeMirror extension for URL paste over selection, formatted HTML-to-markdown paste, and Ctrl+Shift+V plain-text paste. */
export function pasteExtension(): Extension {
  return Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (view.composing) return false;
        const mod = event.ctrlKey || event.metaKey;
        if (mod && event.shiftKey && !event.altKey && event.code === "KeyV") {
          event.preventDefault();
          void readClipboardText().then((text) => {
            if (text === null || text.length === 0) return;
            insertPastedText(view, text);
          });
          return true;
        }
        return false;
      },
      paste(event, view) {
        const dt = event.clipboardData;
        if (!dt) return false;

        // 1. Plain text that is a URL over a selection -> pasteUrl (task 022)
        const plain = dt.getData("text/plain") ?? "";
        if (plain.length > 0) {
          const { state } = currentTextState(view);
          const linked = pasteUrl(state, plain);
          if (linked) {
            event.preventDefault();
            const change = minimalChange(state.doc, linked.doc);
            view.dispatch({
              changes: change ?? undefined,
              selection: { anchor: linked.from, head: linked.to },
              scrollIntoView: true,
              userEvent: "input.paste",
              annotations: isolateHistory.of("full"),
            });
            return true;
          }
        }

        // 2. HTML present and converts to non-empty markdown -> insert markdown as one undo step
        const html = dt.getData("text/html") ?? "";
        if (html.length > 0) {
          const nodes = parseHtmlToNodes(html);
          const md = htmlToMarkdown(nodes);
          if (md.length > 0) {
            event.preventDefault();
            insertPastedText(view, md);
            return true;
          }
        }

        // 3. Otherwise fall through to CodeMirror's normal plain-text paste
        return false;
      },
    }),
  );
}
