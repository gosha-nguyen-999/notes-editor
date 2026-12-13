import { type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { isImageFileName } from "../core/attachments";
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

/** Read plain text from the clipboard and insert it as a single undo step. */
export function runPlainTextPaste(view: EditorView): void {
  void readClipboardText().then((text) => {
    if (text === null || text.length === 0) return;
    insertPastedText(view, text);
  });
}

function extractClipboardImageFiles(dt: DataTransfer): File[] {
  const images: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (!file) continue;
      if (file.type.startsWith("image/") || isImageFileName(file.name)) {
        images.push(file);
      }
    }
  }
  if (images.length === 0 && dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i++) {
      const file = dt.files[i];
      if (file.type.startsWith("image/") || isImageFileName(file.name)) {
        images.push(file);
      }
    }
  }
  return images;
}

/** CodeMirror extension for image paste, URL paste over selection, and formatted HTML-to-markdown paste. */
export function pasteExtension(
  onPasteImageFiles?: (files: File[], view: EditorView) => void,
): Extension {
  return Prec.highest(
    EditorView.domEventHandlers({
      paste(event, view) {
        const dt = event.clipboardData;
        if (!dt) return false;

        // 0. Clipboard image files -> save into <Page>/.assets/ and insert markdown embeds
        if (onPasteImageFiles) {
          const imageFiles = extractClipboardImageFiles(dt);
          if (imageFiles.length > 0) {
            event.preventDefault();
            onPasteImageFiles(imageFiles, view);
            return true;
          }
        }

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
