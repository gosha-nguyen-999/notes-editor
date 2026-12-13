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
  applyLink,
  findLinks,
  linkAt,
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

export interface LinkReplacementSpec {
  from: number;
  to: number;
  label: string;
  title: string;
  kind: LinkInfo["kind"];
}

export function linkReplacementSpecs(state: EditorState): LinkReplacementSpec[] {
  const links = findLinks(state);
  return links.map((link) => ({
    from: link.from,
    to: link.to,
    label:
      link.kind === "link"
        ? link.text || shortenUrl(link.url)
        : shortenUrl(link.url),
    title: link.href,
    kind: link.kind,
  }));
}

class LinkWidget extends WidgetType {
  readonly spec: LinkReplacementSpec;

  constructor(spec: LinkReplacementSpec) {
    super();
    this.spec = spec;
  }

  eq(other: LinkWidget): boolean {
    return (
      this.spec.from === other.spec.from &&
      this.spec.to === other.spec.to &&
      this.spec.label === other.spec.label &&
      this.spec.title === other.spec.title &&
      this.spec.kind === other.spec.kind
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "md-link md-link-widget";
    span.dataset.linkFrom = String(this.spec.from);
    span.dataset.linkTo = String(this.spec.to);
    span.title = this.spec.title;
    span.textContent = this.spec.label;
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

  const specs = linkReplacementSpecs(view.state);
  if (specs.length === 0) return Decoration.none;

  const decos: Range<Decoration>[] = [];
  for (const spec of specs) {
    const visible = ranges.some((r) => spec.to >= r.from && spec.from <= r.to);
    if (!visible) continue;

    decos.push(
      Decoration.replace({
        widget: new LinkWidget(spec),
      }).range(spec.from, spec.to),
    );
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

  const widgetEl = el.closest(".md-link-widget") as HTMLElement | null;
  if (widgetEl) {
    const fromNum = Number(widgetEl.dataset.linkFrom);
    const links = findLinks(view.state);
    const match = links.find((l) => l.from === fromNum) ?? null;
    if (match) {
      return { link: match, rect: widgetEl.getBoundingClientRect() };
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
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = buildLinkDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (plugin) =>
        EditorView.atomicRanges.of(
          (view) => view.plugin(plugin)?.decorations ?? Decoration.none,
        ),
    },
  );

  let downX = 0;
  let downY = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTouchHandledAt = 0;

  const domHandlers = Prec.high(
    EditorView.domEventHandlers({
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

        // Prevent clicking a link widget from moving the cursor inside raw Markdown.
        const el = event.target instanceof HTMLElement ? event.target : null;
        if (el?.closest(".md-link-widget") && !event.altKey && !event.shiftKey) {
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
        const el = event.target instanceof HTMLElement ? event.target : null;
        if (!el?.closest(".md-link-widget") && !view.state.selection.main.empty) {
          return false;
        }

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
    }),
  );

  // Move CodeMirror's add-a-cursor click modifier from Ctrl/Meta to Alt+click.
  const altMultiCursor = [
    EditorState.allowMultipleSelections.of(true),
    EditorView.clickAddsSelectionRange.of((event) => event.altKey),
  ];

  return [decoPlugin, domHandlers, altMultiCursor];
}
