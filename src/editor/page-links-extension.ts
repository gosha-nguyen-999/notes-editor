import {
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { findPageLinks, type PageLink } from "../core/page-links";
import type { TreeNode } from "../core/pages";
import { currentTextState, minimalChange } from "./list-keymap";
import {
  applyPageLinkEdit,
  applyPageLinkPick,
  pageLinkAt,
  pageLinkTrigger,
  removePageLink,
  resolvePageTarget,
  type PageLinkTrigger,
} from "./page-links-editor";

export interface PageLinkPopupRequest {
  link: PageLink;
  anchor: { x: number; y: number };
}

export interface PageLinkPickerRequest {
  trigger: PageLinkTrigger;
  anchor: { x: number; y: number };
}

export type PageLinkPickerKey =
  | "ArrowUp"
  | "ArrowDown"
  | "Enter"
  | "Tab"
  | "Escape";

export interface PageLinkUiHandlers {
  onOpenPopup: (req: PageLinkPopupRequest) => void;
  onClosePopup: () => void;
  onOpenOrCreatePage: (target: string) => void;
  onPickerTrigger: (req: PageLinkPickerRequest | null) => void;
  onPickerKey: (key: PageLinkPickerKey) => boolean;
}

export const setPageLinksTree = StateEffect.define<TreeNode[]>();

export const pageLinksTreeField = StateField.define<TreeNode[]>({
  create: () => [],
  update(value, tr) {
    for (const eff of tr.effects) {
      if (eff.is(setPageLinksTree)) {
        return eff.value;
      }
    }
    return value;
  },
});

export const pageLinksField = StateField.define<PageLink[]>({
  create(state) {
    return findPageLinks(state.doc.toString());
  },
  update(value, tr) {
    return tr.docChanged ? findPageLinks(tr.state.doc.toString()) : value;
  },
});

const uiHandlersMap = new WeakMap<EditorView, PageLinkUiHandlers>();

export function registerPageLinkUiHandlers(
  view: EditorView,
  handlers: PageLinkUiHandlers | null,
): void {
  if (handlers) {
    uiHandlersMap.set(view, handlers);
  } else {
    uiHandlersMap.delete(view);
  }
}

const pageLinkMarkDeco = Decoration.mark({ class: "md-page-link" });
const missingPageLinkMarkDeco = Decoration.mark({
  class: "md-page-link md-page-link-missing",
});
const symbolMarkDeco = Decoration.mark({ class: "md-symbol" });

class PageLinkWidget extends WidgetType {
  readonly linkFrom: number;
  readonly linkTo: number;
  readonly target: string;
  readonly displayText: string;
  readonly missing: boolean;

  constructor(link: PageLink, missing: boolean) {
    super();
    this.linkFrom = link.from;
    this.linkTo = link.to;
    this.target = link.target;
    this.displayText = link.displayText;
    this.missing = missing;
  }

  eq(other: PageLinkWidget): boolean {
    return (
      this.linkFrom === other.linkFrom &&
      this.linkTo === other.linkTo &&
      this.target === other.target &&
      this.displayText === other.displayText &&
      this.missing === other.missing
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = this.missing
      ? "md-page-link md-page-link-widget md-page-link-missing"
      : "md-page-link md-page-link-widget";
    span.dataset.pageLinkFrom = String(this.linkFrom);
    span.dataset.pageLinkTo = String(this.linkTo);
    span.title = this.target;
    span.textContent = this.displayText;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildPageLinkDecorations(view: EditorView): DecorationSet {
  const ranges = view.visibleRanges;
  if (ranges.length === 0) return Decoration.none;

  const links = view.state.field(pageLinksField);
  if (links.length === 0) return Decoration.none;

  const tree = view.state.field(pageLinksTreeField);
  const sel = view.state.selection.main;
  const decos: Range<Decoration>[] = [];

  for (const link of links) {
    const visible = ranges.some((r) => link.to >= r.from && link.from <= r.to);
    if (!visible) continue;

    const missing = resolvePageTarget(tree, link.target) === null;
    const cursorOutside = sel.to < link.from || sel.from > link.to;

    if (cursorOutside) {
      decos.push(
        Decoration.replace({
          widget: new PageLinkWidget(link, missing),
        }).range(link.from, link.to),
      );
    } else {
      const openEnd = link.from + 2;
      const closeStart = link.to - 2;
      if (openEnd <= closeStart) {
        decos.push(symbolMarkDeco.range(link.from, openEnd));

        const mark = missing ? missingPageLinkMarkDeco : pageLinkMarkDeco;
        if (link.label !== null) {
          const inner = view.state.doc.sliceString(openEnd, closeStart);
          const pipeOffset = inner.indexOf("|");
          if (pipeOffset !== -1) {
            const pipeEnd = openEnd + pipeOffset + 1;
            decos.push(symbolMarkDeco.range(openEnd, pipeEnd));
            if (pipeEnd < closeStart) {
              decos.push(mark.range(pipeEnd, closeStart));
            }
          } else if (openEnd < closeStart) {
            decos.push(mark.range(openEnd, closeStart));
          }
        } else if (openEnd < closeStart) {
          decos.push(mark.range(openEnd, closeStart));
        }

        decos.push(symbolMarkDeco.range(closeStart, link.to));
      }
    }
  }

  return Decoration.set(decos, true);
}

function pageLinkFromTarget(
  view: EditorView,
  target: EventTarget | null,
  clientX: number,
  clientY: number,
): { link: PageLink; rect: DOMRect | null } | null {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return null;

  const widgetEl = el.closest(".md-page-link-widget") as HTMLElement | null;
  if (widgetEl) {
    const fromNum = Number(widgetEl.dataset.pageLinkFrom);
    const links = view.state.field(pageLinksField);
    const match = links.find((l) => l.from === fromNum) ?? null;
    if (match) {
      return { link: match, rect: widgetEl.getBoundingClientRect() };
    }
    return null;
  }

  const linkEl = el.closest(".md-page-link") as HTMLElement | null;
  if (!linkEl) return null;

  const pos = view.posAtCoords({ x: clientX, y: clientY });
  if (pos === null) return null;

  const links = view.state.field(pageLinksField);
  const match = pageLinkAt(links, pos);
  if (!match) return null;
  return { link: match, rect: linkEl.getBoundingClientRect() };
}

function anchorBelowPageLink(
  view: EditorView,
  link: PageLink,
  rect: DOMRect | null,
): { x: number; y: number } {
  if (rect && (rect.width > 0 || rect.height > 0)) {
    return { x: rect.left, y: rect.bottom + 4 };
  }
  const coords = view.coordsAtPos(link.from);
  if (coords) {
    return { x: coords.left, y: coords.bottom + 4 };
  }
  const viewRect = view.dom.getBoundingClientRect();
  return { x: viewRect.left + 16, y: viewRect.top + 48 };
}

function anchorForTrigger(
  view: EditorView,
  trigger: PageLinkTrigger,
): { x: number; y: number } {
  const coords = view.coordsAtPos(trigger.from) ?? view.coordsAtPos(trigger.to);
  if (coords) {
    return { x: coords.left, y: coords.bottom + 4 };
  }
  const viewRect = view.dom.getBoundingClientRect();
  return { x: viewRect.left + 16, y: viewRect.top + 48 };
}

/** Apply a `[[` autocomplete pick in a single undo step. */
export function runApplyPageLinkPick(
  view: EditorView,
  trigger: PageLinkTrigger,
  targetPath: string,
): void {
  const { state } = currentTextState(view);
  const next = applyPageLinkPick(state, trigger, targetPath);
  const change = minimalChange(state.doc, next.doc);
  view.dispatch({
    changes: change ?? undefined,
    selection: { anchor: next.from, head: next.to },
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** Apply a page link edit (target and optional label) in a single undo step. */
export function runApplyPageLinkEdit(
  view: EditorView,
  existing: PageLink,
  target: string,
  label: string | null,
): void {
  const { state } = currentTextState(view);
  const next = applyPageLinkEdit(state, existing, target, label);
  const change = minimalChange(state.doc, next.doc);
  view.dispatch({
    changes: change ?? undefined,
    selection: { anchor: next.from, head: next.to },
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** Unwrap a page link to its displayText in a single undo step. */
export function runRemovePageLink(
  view: EditorView,
  existing: PageLink,
): void {
  const { state } = currentTextState(view);
  const next = removePageLink(state, existing);
  const change = minimalChange(state.doc, next.doc);
  view.dispatch({
    changes: change ?? undefined,
    selection: { anchor: next.from, head: next.to },
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

const pickerMeasureKey = {};

/** CodeMirror extension for `[[Page links]]` display, click/tap popup, Ctrl+click, and `[[` autocomplete trigger. */
export function pageLinksExtension(initialTree: TreeNode[] = []): Extension {
  const treeField = pageLinksTreeField.init(() => initialTree);

  const decoPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildPageLinkDecorations(view);
      }

      update(update: ViewUpdate) {
        const treeChanged =
          update.state.field(pageLinksTreeField) !==
          update.startState.field(pageLinksTreeField);
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          treeChanged
        ) {
          this.decorations = buildPageLinkDecorations(update.view);
        }

        if (update.docChanged || update.selectionSet) {
          const handlers = uiHandlersMap.get(update.view);
          if (handlers) {
            const main = update.state.selection.main;
            if (!main.empty) {
              handlers.onPickerTrigger(null);
            } else {
              const trigger = pageLinkTrigger(
                update.state.doc.toString(),
                main.head,
              );
              if (!trigger) {
                handlers.onPickerTrigger(null);
              } else {
                update.view.requestMeasure({
                  key: pickerMeasureKey,
                  read(view) {
                    const curMain = view.state.selection.main;
                    if (!curMain.empty) return null;
                    const curTrigger = pageLinkTrigger(
                      view.state.doc.toString(),
                      curMain.head,
                    );
                    if (!curTrigger) return null;
                    return {
                      trigger: curTrigger,
                      anchor: anchorForTrigger(view, curTrigger),
                    };
                  },
                  write(result, view) {
                    uiHandlersMap.get(view)?.onPickerTrigger(result);
                  },
                });
              }
            }
          }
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
      mousedown(event, view) {
        if (event.button !== 0) return false;
        downX = event.clientX;
        downY = event.clientY;
        const hit = pageLinkFromTarget(
          view,
          event.target,
          event.clientX,
          event.clientY,
        );
        if (!hit) return false;

        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          event.preventDefault();
          return true;
        }

        const el = event.target instanceof HTMLElement ? event.target : null;
        if (el?.closest(".md-page-link-widget") && !event.altKey && !event.shiftKey) {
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

        const hit = pageLinkFromTarget(
          view,
          event.target,
          event.clientX,
          event.clientY,
        );
        if (!hit) return false;

        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          event.preventDefault();
          handlers.onClosePopup();
          handlers.onOpenOrCreatePage(hit.link.target);
          return true;
        }

        if (event.altKey || event.shiftKey) return false;

        const dx = Math.abs(event.clientX - downX);
        const dy = Math.abs(event.clientY - downY);
        if (dx > 5 || dy > 5) return false;
        if (!view.state.selection.main.empty) return false;

        handlers.onOpenPopup({
          link: hit.link,
          anchor: anchorBelowPageLink(view, hit.link, hit.rect),
        });
        return false;
      },
      touchstart(event) {
        const el = event.target instanceof HTMLElement ? event.target : null;
        if (!el?.closest(".md-page-link")) return false;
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

        const hit = pageLinkFromTarget(
          view,
          event.target,
          touch.clientX,
          touch.clientY,
        );
        if (!hit) return false;

        // Prevent focusing the editor / opening the soft keyboard on phone tap.
        event.preventDefault();
        lastTouchHandledAt = Date.now();
        handlers.onOpenPopup({
          link: hit.link,
          anchor: anchorBelowPageLink(view, hit.link, hit.rect),
        });
        return true;
      },
    }),
  );

  const pickerKeymap = Prec.highest(
    keymap.of([
      {
        key: "ArrowDown",
        run: (view) => uiHandlersMap.get(view)?.onPickerKey("ArrowDown") ?? false,
      },
      {
        key: "ArrowUp",
        run: (view) => uiHandlersMap.get(view)?.onPickerKey("ArrowUp") ?? false,
      },
      {
        key: "Enter",
        run: (view) => uiHandlersMap.get(view)?.onPickerKey("Enter") ?? false,
      },
      {
        key: "Tab",
        run: (view) => uiHandlersMap.get(view)?.onPickerKey("Tab") ?? false,
      },
      {
        key: "Escape",
        run: (view) => uiHandlersMap.get(view)?.onPickerKey("Escape") ?? false,
      },
    ]),
  );

  return [treeField, pageLinksField, decoPlugin, domHandlers, pickerKeymap];
}
