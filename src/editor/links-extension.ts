import {
  EditorState,
  type Extension,
  Prec,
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
import { currentTextState, minimalChange } from "./list-keymap";
import {
  MAX_URL_SHOWN,
  applyLink,
  findLinks,
  linkAt,
  pasteUrl,
  shortenUrl,
  type LinkInfo,
} from "./links";

export interface LinkPopupRequest {
  link: LinkInfo;
  anchor: { x: number; y: number };
}

export interface LinkFormRequest {
  existing: LinkInfo | null;
  initialText: string;
  initialUrl: string;
  anchor: { x: number; y: number };
}

export interface LinkUiHandlers {
  onOpenPopup: (req: LinkPopupRequest) => void;
  onClosePopup: () => void;
  onOpenForm: (req: LinkFormRequest) => void;
  onOpenLink: (href: string) => void;
}

const uiHandlersMap = new WeakMap<EditorView, LinkUiHandlers>();

export function registerLinkUiHandlers(
  view: EditorView,
  handlers: LinkUiHandlers | null,
): void {
  if (handlers) {
    uiHandlersMap.set(view, handlers);
  } else {
    uiHandlersMap.delete(view);
  }
}

const linkMarkDeco = Decoration.mark({ class: "md-link" });
const symbolMarkDeco = Decoration.mark({ class: "md-symbol" });

class ShortUrlWidget extends WidgetType {
  readonly linkFrom: number;
  readonly linkTo: number;
  readonly url: string;
  readonly shortened: string;

  constructor(link: LinkInfo) {
    super();
    this.linkFrom = link.from;
    this.linkTo = link.to;
    this.url = link.url;
    this.shortened = shortenUrl(link.url);
  }

  eq(other: ShortUrlWidget): boolean {
    return (
      this.linkFrom === other.linkFrom &&
      this.linkTo === other.linkTo &&
      this.url === other.url
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "md-link md-link-short";
    span.dataset.linkFrom = String(this.linkFrom);
    span.dataset.linkTo = String(this.linkTo);
    span.title = this.url;
    span.textContent = this.shortened;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildLinkDecorations(view: EditorView): DecorationSet {
  const ranges = view.visibleRanges;
  if (ranges.length === 0) return Decoration.none;

  let maxTo = 0;
  for (const r of ranges) {
    if (r.to > maxTo) maxTo = r.to;
  }
  ensureSyntaxTree(view.state, maxTo, 50);

  const links = findLinks(view.state);
  if (links.length === 0) return Decoration.none;

  const sel = view.state.selection.main;
  const decos: Range<Decoration>[] = [];

  for (const link of links) {
    const visible = ranges.some((r) => link.to >= r.from && link.from <= r.to);
    if (!visible) continue;

    if (link.kind === "bare") {
      const cursorInside = sel.to >= link.from && sel.from <= link.to;
      if (link.url.length > MAX_URL_SHOWN && !cursorInside) {
        decos.push(
          Decoration.replace({
            widget: new ShortUrlWidget(link),
          }).range(link.from, link.to),
        );
      } else if (link.textFrom < link.textTo) {
        decos.push(linkMarkDeco.range(link.textFrom, link.textTo));
      }
    } else if (link.kind === "link") {
      if (link.from < link.textFrom) {
        decos.push(symbolMarkDeco.range(link.from, link.textFrom));
      }
      if (link.textFrom < link.textTo) {
        decos.push(linkMarkDeco.range(link.textFrom, link.textTo));
      }
      if (link.textTo < link.to) {
        decos.push(symbolMarkDeco.range(link.textTo, link.to));
      }
    } else if (link.kind === "autolink") {
      if (link.from < link.textFrom) {
        decos.push(symbolMarkDeco.range(link.from, link.textFrom));
      }
      if (link.textFrom < link.textTo) {
        decos.push(linkMarkDeco.range(link.textFrom, link.textTo));
      }
      if (link.textTo < link.to) {
        decos.push(symbolMarkDeco.range(link.textTo, link.to));
      }
    }
  }

  return Decoration.set(decos, true);
}

function linkFromTarget(
  view: EditorView,
  target: EventTarget | null,
  clientX: number,
  clientY: number,
): { link: LinkInfo; rect: DOMRect | null } | null {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return null;

  const shortEl = el.closest(".md-link-short") as HTMLElement | null;
  if (shortEl) {
    const fromNum = Number(shortEl.dataset.linkFrom);
    const links = findLinks(view.state);
    const match = links.find((l) => l.from === fromNum) ?? null;
    if (match) {
      return { link: match, rect: shortEl.getBoundingClientRect() };
    }
    return null;
  }

  const linkEl = el.closest(".md-link") as HTMLElement | null;
  if (!linkEl) return null;

  const pos = view.posAtCoords({ x: clientX, y: clientY });
  if (pos === null) return null;

  const links = findLinks(view.state);
  const match = linkAt(links, pos);
  if (!match) return null;
  return { link: match, rect: linkEl.getBoundingClientRect() };
}

function anchorBelowLink(
  view: EditorView,
  link: LinkInfo,
  rect: DOMRect | null,
): { x: number; y: number } {
  if (rect && (rect.width > 0 || rect.height > 0)) {
    return { x: rect.left, y: rect.bottom + 4 };
  }
  const coords = view.coordsAtPos(link.textFrom) ?? view.coordsAtPos(link.from);
  if (coords) {
    return { x: coords.left, y: coords.bottom + 4 };
  }
  const viewRect = view.dom.getBoundingClientRect();
  return { x: viewRect.left + 16, y: viewRect.top + 48 };
}

/** Open the link form for Ctrl+K (editing the link under cursor, or creating from selection/empty). */
export function openLinkFormForSelection(view: EditorView): void {
  const handlers = uiHandlersMap.get(view);
  if (!handlers) return;

  const main = view.state.selection.main;
  const links = findLinks(view.state);
  let existing: LinkInfo | null = null;
  if (main.empty) {
    existing = linkAt(links, main.from);
  } else {
    const candidate = linkAt(links, main.from);
    if (candidate && main.to <= candidate.to) {
      existing = candidate;
    }
  }

  const initialText = existing
    ? existing.text
    : view.state.doc.sliceString(main.from, main.to);
  const initialUrl = existing ? existing.url : "";

  const pos = existing ? existing.from : main.head;
  const coords = view.coordsAtPos(pos);
  const viewRect = view.dom.getBoundingClientRect();
  const anchor = coords
    ? { x: coords.left, y: coords.bottom + 4 }
    : { x: viewRect.left + 16, y: viewRect.top + 48 };

  handlers.onClosePopup();
  handlers.onOpenForm({
    existing,
    initialText,
    initialUrl,
    anchor,
  });
}

/** Apply a link edit or insertion in a single undo step. */
export function runApplyLink(
  view: EditorView,
  existing: LinkInfo | null,
  text: string,
  url: string,
): void {
  const { state } = currentTextState(view);
  const next = applyLink(state, existing, text, url);
  const change = minimalChange(state.doc, next.doc);
  view.dispatch({
    changes: change ?? undefined,
    selection: { anchor: next.from, head: next.to },
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** CodeMirror extension for link styling, URL shortening, click popup, Ctrl+click, Ctrl+K, and URL paste. */
export function linksExtension(): Extension {
  const decoPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildLinkDecorations(view);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = buildLinkDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );

  let downX = 0;
  let downY = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTouchHandledAt = 0;

  const domHandlers = Prec.high(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (view.composing) return false;
        const mod = event.ctrlKey || event.metaKey;
        if (mod && !event.shiftKey && !event.altKey && event.code === "KeyK") {
          openLinkFormForSelection(view);
          event.preventDefault();
          return true;
        }
        return false;
      },
      mousedown(event, view) {
        if (event.button !== 0) return false;
        downX = event.clientX;
        downY = event.clientY;
        const hit = linkFromTarget(view, event.target, event.clientX, event.clientY);
        if (!hit) return false;

        // Ctrl+click opens directly; prevent selection changes on mousedown.
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          event.preventDefault();
          return true;
        }

        // Prevent clicking a shortened bare URL from moving the cursor inside and
        // immediately expanding it before the popup opens.
        const el = event.target instanceof HTMLElement ? event.target : null;
        if (el?.closest(".md-link-short") && !event.altKey && !event.shiftKey) {
          event.preventDefault();
          return true;
        }

        return false;
      },
      click(event, view) {
        if (event.button !== 0) return false;
        if (Date.now() - lastTouchHandledAt < 450) return false;
        const handlers = uiHandlersMap.get(view);
        if (!handlers) return false;

        const hit = linkFromTarget(view, event.target, event.clientX, event.clientY);
        if (!hit) return false;

        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          event.preventDefault();
          handlers.onClosePopup();
          handlers.onOpenLink(hit.link.href);
          return true;
        }

        if (event.altKey || event.shiftKey) return false;

        // Ignore mouse drags that selected text
        const dx = Math.abs(event.clientX - downX);
        const dy = Math.abs(event.clientY - downY);
        if (dx > 5 || dy > 5) return false;
        if (!view.state.selection.main.empty) return false;

        handlers.onOpenPopup({
          link: hit.link,
          anchor: anchorBelowLink(view, hit.link, hit.rect),
        });
        return false;
      },
      touchstart(event) {
        const el = event.target instanceof HTMLElement ? event.target : null;
        if (!el?.closest(".md-link")) return false;
        if (event.touches.length === 1) {
          touchStartX = event.touches[0].clientX;
          touchStartY = event.touches[0].clientY;
        }
        return false;
      },
      touchend(event, view) {
        const handlers = uiHandlersMap.get(view);
        if (!handlers) return false;
        if (event.changedTouches.length !== 1) return false;
        const touch = event.changedTouches[0];
        const dx = Math.abs(touch.clientX - touchStartX);
        const dy = Math.abs(touch.clientY - touchStartY);
        if (dx >= 10 || dy >= 10) return false;

        const hit = linkFromTarget(view, event.target, touch.clientX, touch.clientY);
        if (!hit) return false;

        // Prevent focusing the editor / opening the soft keyboard on phone tap.
        event.preventDefault();
        lastTouchHandledAt = Date.now();
        handlers.onOpenPopup({
          link: hit.link,
          anchor: anchorBelowLink(view, hit.link, hit.rect),
        });
        return true;
      },
      paste(event, view) {
        const text = event.clipboardData?.getData("text/plain");
        if (!text) return false;
        const { state } = currentTextState(view);
        const next = pasteUrl(state, text);
        if (!next) return false;

        event.preventDefault();
        const change = minimalChange(state.doc, next.doc);
        view.dispatch({
          changes: change ?? undefined,
          selection: { anchor: next.from, head: next.to },
          scrollIntoView: true,
          userEvent: "input.paste",
          annotations: isolateHistory.of("full"),
        });
        return true;
      },
    }),
  );

  // Move CodeMirror's add-a-cursor click modifier from Ctrl/Meta to Alt+click.
  const altMultiCursor = [
    EditorState.allowMultipleSelections.of(true),
    EditorView.clickAddsSelectionRange.of((event) => event.altKey),
  ];

  return [decoPlugin, domHandlers, altMultiCursor];
}
