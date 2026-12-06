import {
  type ChangeSpec,
  EditorState,
  type Extension,
  MapMode,
  Prec,
  type Range,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  WidgetType,
} from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import type { FoldKey } from "../core/fold-state";
import { makeFoldKeys, resolveFoldKeys } from "./folding";
import { currentTextState, minimalChange } from "./list-keymap";
import { markdownExtension, markdownStyles } from "./md-style";
import {
  removeToggle,
  setToggleDefault,
  toggleAt,
  wrapInToggle,
} from "./toggle-edit";
import { findToggles, isOpen, type Toggle } from "./toggles";

const SUMMARY_LINE_RE = /^([ \t]*<summary>)(.*)(<\/summary>[ \t]*)$/i;
const NARROW_MEDIA = "(max-width: 699px)";

const titleMarkdownExt = [markdownExtension()];

const docTextCache = new WeakMap<Text, string>();
function docText(doc: Text): string {
  let text = docTextCache.get(doc);
  if (text === undefined) {
    text = doc.toString();
    docTextCache.set(doc, text);
  }
  return text;
}

const markDecoCache = new Map<string, Decoration>();
function markDecoration(cls: string): Decoration {
  let deco = markDecoCache.get(cls);
  if (!deco) {
    deco = Decoration.mark({ class: cls });
    markDecoCache.set(cls, deco);
  }
  return deco;
}

/** Flip the peek state for the toggle whose summary is on `summaryLine` (1-based). */
export const togglePeekEffect = StateEffect.define<number>();

/** Add a 1-based summary line to peekedSummaryLines (e.g. so a newly created toggle opens on screen). */
export const addPeekLineEffect = StateEffect.define<number>();

/** Remove a 1-based summary line from peekedSummaryLines (e.g. after changing a toggle's default state). */
export const removePeekLineEffect = StateEffect.define<number>();

/** Replace the set of peeked 1-based summary lines (used on page open / external reload). */
export const setPeekLinesEffect = StateEffect.define<readonly number[]>();

export interface ToggleMenuAnchor {
  summaryLine: number;
  defaultOpen: boolean;
  anchor: { x: number; y: number };
}

type OpenMenuCallback = (info: ToggleMenuAnchor) => void;

const openMenuCallbacks = new WeakMap<EditorView, OpenMenuCallback>();

export interface ToggleFieldState {
  toggles: Toggle[];
  peekedSummaryLines: ReadonlySet<number>;
  decorations: DecorationSet;
}

class ToggleArrowWidget extends WidgetType {
  readonly summaryLine: number;
  readonly open: boolean;

  constructor(summaryLine: number, open: boolean) {
    super();
    this.summaryLine = summaryLine;
    this.open = open;
  }

  eq(other: ToggleArrowWidget): boolean {
    return (
      this.summaryLine === other.summaryLine && this.open === other.open
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement("span");
    btn.className = this.open
      ? "md-toggle-arrow is-open"
      : "md-toggle-arrow";
    btn.dataset.summaryLine = String(this.summaryLine);
    btn.setAttribute("role", "button");
    btn.setAttribute(
      "aria-label",
      this.open ? "Close toggle" : "Open toggle",
    );
    btn.setAttribute("aria-expanded", String(this.open));
    btn.textContent = this.open ? "▼" : "▶";

    let touchStartX = 0;
    let touchStartY = 0;

    const flip = () => {
      view.dispatch({ effects: togglePeekEffect.of(this.summaryLine) });
    };

    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    btn.addEventListener(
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

    btn.addEventListener("touchend", (e) => {
      e.stopPropagation();
      if (e.changedTouches.length !== 1) return;
      const dx = Math.abs(e.changedTouches[0].clientX - touchStartX);
      const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);
      if (dx < 10 && dy < 10) {
        e.preventDefault();
        flip();
      }
    });

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      flip();
    });

    return btn;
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

class ToggleMenuButtonWidget extends WidgetType {
  readonly summaryLine: number;
  readonly defaultOpen: boolean;

  constructor(summaryLine: number, defaultOpen: boolean) {
    super();
    this.summaryLine = summaryLine;
    this.defaultOpen = defaultOpen;
  }

  eq(other: ToggleMenuButtonWidget): boolean {
    return (
      this.summaryLine === other.summaryLine &&
      this.defaultOpen === other.defaultOpen
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "md-toggle-menu-btn";
    btn.tabIndex = -1;
    btn.dataset.summaryLine = String(this.summaryLine);
    btn.setAttribute("aria-label", "Toggle actions");
    btn.title = "Toggle actions";
    btn.textContent = "⋯";

    let touchStartX = 0;
    let touchStartY = 0;

    const openMenu = () => {
      const cb = openMenuCallbacks.get(view);
      if (!cb) return;
      const rect = btn.getBoundingClientRect();
      cb({
        summaryLine: this.summaryLine,
        defaultOpen: this.defaultOpen,
        anchor: { x: rect.right, y: rect.bottom + 2 },
      });
    };

    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    btn.addEventListener(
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

    btn.addEventListener("touchend", (e) => {
      e.stopPropagation();
      if (e.changedTouches.length !== 1) return;
      const dx = Math.abs(e.changedTouches[0].clientX - touchStartX);
      const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);
      if (dx < 10 && dy < 10) {
        e.preventDefault();
        openMenu();
      }
    });

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    });

    return btn;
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

function buildToggleDecorations(
  doc: Text,
  toggles: Toggle[],
  peekedSummaryLines: ReadonlySet<number>,
): DecorationSet {
  if (toggles.length === 0) return Decoration.none;

  const openFlags: boolean[] = toggles.map((t) =>
    isOpen(t, peekedSummaryLines.has(t.summaryLine)),
  );
  const hiddenByAncestor: boolean[] = new Array(toggles.length).fill(false);
  for (let i = 0; i < toggles.length; i++) {
    const p = toggles[i].parent;
    if (p !== null && (hiddenByAncestor[p] || !openFlags[p])) {
      hiddenByAncestor[i] = true;
    }
  }

  const decos: Range<Decoration>[] = [];
  const hiddenRanges: { from: number; to: number }[] = [];
  const summaryStartLines = new Set<number>();
  const hiddenLines = new Set<number>();

  // Record which lines are toggle headers or hidden lines
  for (let i = 0; i < toggles.length; i++) {
    if (hiddenByAncestor[i]) continue;
    const t = toggles[i];
    const open = openFlags[i];

    const detailsLineObj = doc.line(t.detailsLine);
    const summaryLineObj = doc.line(t.summaryLine);
    const closeLineObj = doc.line(t.closeLine);

    const sm = SUMMARY_LINE_RE.exec(summaryLineObj.text);
    if (!sm) continue;

    const openTagEnd = summaryLineObj.from + sm[1].length;
    const rawTitle = sm[2];
    const closeTagStart = openTagEnd + rawTitle.length;

    summaryStartLines.add(t.detailsLine);
    for (let ln = t.detailsLine + 1; ln <= t.summaryLine; ln++) {
      hiddenLines.add(ln);
    }

    // Line class on the merged summary line (starts at detailsLineObj.from)
    if (t.depth > 0) {
      decos.push(
        Decoration.line({
          class: "md-toggle-summary md-toggle-nested",
          attributes: {
            style: `--toggle-depth: ${t.depth}`,
            "data-toggle-summary-line": String(t.summaryLine),
          },
        }).range(detailsLineObj.from),
      );
    } else {
      decos.push(
        Decoration.line({
          class: "md-toggle-summary",
          attributes: {
            "data-toggle-summary-line": String(t.summaryLine),
          },
        }).range(detailsLineObj.from),
      );
    }

    // Replace <details> ... <summary> with arrow widget
    decos.push(
      Decoration.replace({
        widget: new ToggleArrowWidget(t.summaryLine, open),
      }).range(detailsLineObj.from, openTagEnd),
    );

    // Style markdown inside the editable title span
    if (rawTitle.length > 0) {
      const titleState = EditorState.create({
        doc: rawTitle,
        extensions: titleMarkdownExt,
      });
      const { marks } = markdownStyles(titleState);
      for (const m of marks) {
        decos.push(
          markDecoration(m.cls).range(
            openTagEnd + m.from,
            openTagEnd + m.to,
          ),
        );
      }
    }

    if (!open) {
      // Closed: replace </summary> through end of </details> with the menu button widget
      decos.push(
        Decoration.replace({
          widget: new ToggleMenuButtonWidget(t.summaryLine, t.defaultOpen),
        }).range(closeTagStart, closeLineObj.to),
      );
      for (let ln = t.summaryLine + 1; ln <= t.closeLine; ln++) {
        hiddenLines.add(ln);
      }
    } else {
      // Open: replace </summary> tag on summaryLine with the menu button widget
      decos.push(
        Decoration.replace({
          widget: new ToggleMenuButtonWidget(t.summaryLine, t.defaultOpen),
        }).range(closeTagStart, summaryLineObj.to),
      );
      // Hide </details> line (from preceding newline if possible so no blank line remains)
      const closeHideFrom =
        t.closeLine > 1 ? closeLineObj.from - 1 : closeLineObj.from;
      hiddenRanges.push({ from: closeHideFrom, to: closeLineObj.to });
      hiddenLines.add(t.closeLine);
    }
  }

  // Merge adjacent / overlapping widgetless hidden ranges so CodeMirror never sees overlaps
  hiddenRanges.sort((a, b) => a.from - b.from || a.to - b.to);
  const mergedHidden: { from: number; to: number }[] = [];
  for (const r of hiddenRanges) {
    if (r.from >= r.to) continue;
    const last = mergedHidden[mergedHidden.length - 1];
    if (last && r.from <= last.to) {
      if (r.to > last.to) last.to = r.to;
    } else {
      mergedHidden.push({ from: r.from, to: r.to });
    }
  }
  const emptyReplace = Decoration.replace({});
  for (const r of mergedHidden) {
    decos.push(emptyReplace.range(r.from, r.to));
  }

  // Style visible body lines inside open toggles with nesting depth guide,
  // skipping trailing blank lines immediately before </details> so no empty guide stub appears.
  const bodyDepthByLine = new Map<number, number>();
  for (let i = 0; i < toggles.length; i++) {
    if (hiddenByAncestor[i] || !openFlags[i]) continue;
    const t = toggles[i];
    const bodyDepth = t.depth + 1;
    let lastBodyLine = t.closeLine - 1;
    while (
      lastBodyLine > t.summaryLine &&
      !hiddenLines.has(lastBodyLine) &&
      !summaryStartLines.has(lastBodyLine) &&
      doc.line(lastBodyLine).text.trim() === ""
    ) {
      lastBodyLine--;
    }
    for (let ln = t.summaryLine + 1; ln <= lastBodyLine; ln++) {
      if (hiddenLines.has(ln) || summaryStartLines.has(ln)) continue;
      bodyDepthByLine.set(ln, bodyDepth);
    }
  }

  for (const [ln, depth] of bodyDepthByLine) {
    const lineObj = doc.line(ln);
    decos.push(
      Decoration.line({
        class: "md-toggle-body",
        attributes: { style: `--toggle-depth: ${depth}` },
      }).range(lineObj.from),
    );
  }

  return Decoration.set(decos, true);
}

export const toggleField = StateField.define<ToggleFieldState>({
  create(state) {
    const toggles = findToggles(docText(state.doc));
    const peekedSummaryLines = new Set<number>();
    const decorations = buildToggleDecorations(
      state.doc,
      toggles,
      peekedSummaryLines,
    );
    return { toggles, peekedSummaryLines, decorations };
  },

  update(value, tr) {
    let toggles = value.toggles;
    let peeked = value.peekedSummaryLines;
    let changed = false;

    if (tr.docChanged) {
      toggles = findToggles(docText(tr.state.doc));
      const validSummaries = new Set(toggles.map((t) => t.summaryLine));
      const mapped = new Set<number>();
      for (const oldLine of peeked) {
        if (oldLine >= 1 && oldLine <= tr.startState.doc.lines) {
          const oldPos = tr.startState.doc.line(oldLine).from;
          const newPos = tr.changes.mapPos(oldPos, 1, MapMode.TrackDel);
          if (newPos !== null) {
            const newLine = tr.state.doc.lineAt(newPos).number;
            if (validSummaries.has(newLine)) {
              mapped.add(newLine);
            }
          }
        }
      }
      peeked = mapped;
      changed = true;
    }

    for (const eff of tr.effects) {
      if (eff.is(setPeekLinesEffect)) {
        const validSummaries = new Set(toggles.map((t) => t.summaryLine));
        const next = new Set<number>();
        for (const ln of eff.value) {
          if (validSummaries.has(ln)) next.add(ln);
        }
        peeked = next;
        changed = true;
      } else if (eff.is(addPeekLineEffect)) {
        const validSummaries = new Set(toggles.map((t) => t.summaryLine));
        if (validSummaries.has(eff.value) && !peeked.has(eff.value)) {
          const next = new Set(peeked);
          next.add(eff.value);
          peeked = next;
          changed = true;
        }
      } else if (eff.is(removePeekLineEffect)) {
        if (peeked.has(eff.value)) {
          const next = new Set(peeked);
          next.delete(eff.value);
          peeked = next;
          changed = true;
        }
      } else if (eff.is(togglePeekEffect)) {
        const validSummaries = new Set(toggles.map((t) => t.summaryLine));
        if (validSummaries.has(eff.value)) {
          const next = new Set(peeked);
          if (next.has(eff.value)) {
            next.delete(eff.value);
          } else {
            next.add(eff.value);
          }
          peeked = next;
          changed = true;
        }
      }
    }

    if (!changed) return value;

    const decorations = buildToggleDecorations(tr.state.doc, toggles, peeked);
    return { toggles, peekedSummaryLines: peeked, decorations };
  },

  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

/** Extract FoldKey[] for all toggles whose current state differs from the file default. */
export function getPeekKeys(state: EditorState): FoldKey[] {
  const field = state.field(toggleField, false);
  if (!field || field.peekedSummaryLines.size === 0) return [];
  return makeFoldKeys(docText(state.doc), [...field.peekedSummaryLines]);
}

/** Resolve saved peek keys against `doc` and return a setPeekLinesEffect if any match. */
export function buildPeekEffect(
  doc: string,
  keys: readonly FoldKey[],
): StateEffect<readonly number[]> | null {
  if (keys.length === 0) return null;
  const lines = resolveFoldKeys(doc, [...keys]);
  if (lines.length === 0) return null;
  return setPeekLinesEffect.of(lines);
}

/** Build togglePeekEffect[] to open every closed toggle enclosing `[from, to]` (used by Search). */
export function openToggleEffectsForRange(
  state: EditorState,
  from: number,
  to: number,
): StateEffect<number>[] {
  const field = state.field(toggleField, false);
  if (!field || field.toggles.length === 0) return [];

  const fromLine = state.doc.lineAt(Math.max(0, Math.min(from, state.doc.length))).number;
  const toLine = state.doc.lineAt(Math.max(0, Math.min(to, state.doc.length))).number;

  const toFlip = new Set<number>();
  for (let i = 0; i < field.toggles.length; i++) {
    const t = field.toggles[i];
    // Match is inside this toggle's body (or anywhere from summaryLine+1 through closeLine)
    if (t.summaryLine < toLine && t.closeLine >= fromLine) {
      let idx: number | null = i;
      while (idx !== null) {
        const cur: Toggle = field.toggles[idx];
        const currentlyOpen = isOpen(
          cur,
          field.peekedSummaryLines.has(cur.summaryLine),
        );
        if (!currentlyOpen) {
          toFlip.add(cur.summaryLine);
        }
        idx = cur.parent;
      }
    }
  }

  return [...toFlip].map((ln) => togglePeekEffect.of(ln));
}

function handleEnterOnSummaryTitle(view: EditorView): boolean {
  const main = view.state.selection.main;
  if (!main.empty) return false;

  const field = view.state.field(toggleField, false);
  if (!field || field.toggles.length === 0) return false;

  const cursorLine = view.state.doc.lineAt(main.from);
  const toggle = field.toggles.find(
    (t) => t.summaryLine === cursorLine.number,
  );
  if (!toggle) return false;

  const sm = SUMMARY_LINE_RE.exec(cursorLine.text);
  if (!sm) return false;

  const openTagEnd = cursorLine.from + sm[1].length;
  const closeTagStart = openTagEnd + sm[2].length;

  // Enter at the end of the title line starts a new line inside the toggle (open it first if closed)
  if (main.from !== closeTagStart) return false;

  const currentlyOpen = isOpen(
    toggle,
    field.peekedSummaryLines.has(toggle.summaryLine),
  );
  const effects: StateEffect<unknown>[] = [];
  if (!currentlyOpen) {
    effects.push(togglePeekEffect.of(toggle.summaryLine));
  }

  // Keep the GitHub blank line right after </summary> intact if one is already present
  let insertPos = cursorLine.to;
  if (toggle.summaryLine + 1 < toggle.closeLine) {
    const nextLine = view.state.doc.line(toggle.summaryLine + 1);
    if (nextLine.text.trim() === "") {
      insertPos = nextLine.to;
    }
  }

  view.dispatch({
    changes: { from: insertPos, to: insertPos, insert: "\n" },
    selection: { anchor: insertPos + 1 },
    effects,
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
  return true;
}

function isNarrowScreen(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(NARROW_MEDIA).matches
  );
}

/** Wrap the main selection in a new toggle and open it on screen (as a peek). */
export function runWrapInToggle(view: EditorView): void {
  const { state, reversed } = currentTextState(view);
  const firstLine1 = view.state.doc.lineAt(state.from).number;
  const newSummaryLine = firstLine1 + 1;
  const next = wrapInToggle(state);
  const change = minimalChange(state.doc, next.doc);
  const selection = reversed
    ? { anchor: next.to, head: next.from }
    : { anchor: next.from, head: next.to };

  view.dispatch({
    changes: change ?? undefined,
    selection,
    effects: addPeekLineEffect.of(newSummaryLine),
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** Set a toggle's default open/closed state in the file and drop its peek so it reflects the new default. */
export function runSetToggleDefault(
  view: EditorView,
  summaryLine: number,
  open: boolean,
): void {
  const { state, reversed } = currentTextState(view);
  const next = setToggleDefault(state, summaryLine, open);
  if (!next) return;
  const change = minimalChange(state.doc, next.doc);
  const selection = reversed
    ? { anchor: next.to, head: next.from }
    : { anchor: next.from, head: next.to };

  view.dispatch({
    changes: change ?? undefined,
    selection,
    effects: removePeekLineEffect.of(summaryLine),
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** Remove the toggle containing `summaryLine`, keeping its title and content. */
export function runRemoveToggle(view: EditorView, summaryLine: number): void {
  const { state, reversed } = currentTextState(view);
  const next = removeToggle(state, summaryLine);
  if (!next) return;

  // Use two narrow hunks (header + footer) when the toggle has body lines so inner
  // toggles' peek/fold positions map cleanly across the body instead of being erased.
  let changes: ChangeSpec | undefined;
  const toggle = toggleAt(state.doc, summaryLine);
  if (toggle) {
    const doc = view.state.doc;
    let bodyStart1 = toggle.summaryLine + 1;
    let bodyEnd1 = toggle.closeLine - 1;
    if (bodyStart1 <= bodyEnd1 && doc.line(bodyStart1).text.trim() === "") {
      bodyStart1++;
    }
    if (bodyStart1 <= bodyEnd1 && doc.line(bodyEnd1).text.trim() === "") {
      bodyEnd1--;
    }
    const candidate: ChangeSpec =
      bodyStart1 <= bodyEnd1
        ? [
            {
              from: doc.line(toggle.detailsLine).from,
              to: doc.line(bodyStart1).from,
              insert: `${toggle.title}\n`,
            },
            {
              from: doc.line(bodyEnd1).to,
              to: doc.line(toggle.closeLine).to,
              insert: "",
            },
          ]
        : {
            from: doc.line(toggle.detailsLine).from,
            to: doc.line(toggle.closeLine).to,
            insert: toggle.title,
          };
    if (view.state.changes(candidate).apply(doc).toString() === next.doc) {
      changes = candidate;
    }
  }
  if (!changes) {
    changes = minimalChange(state.doc, next.doc) ?? undefined;
  }

  const selection = reversed
    ? { anchor: next.to, head: next.from }
    : { anchor: next.from, head: next.to };

  view.dispatch({
    changes,
    selection,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

/** Register the menu callback for a mounted EditorView. */
export function registerToggleMenuHandler(
  view: EditorView,
  handler: OpenMenuCallback | null,
): void {
  if (handler) {
    openMenuCallbacks.set(view, handler);
  } else {
    openMenuCallbacks.delete(view);
  }
}

/** CodeMirror extension for Notion-style toggle blocks (<details>/<summary>). */
export function toggleBlocksExtension(): Extension {
  const enterKeymap = Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: handleEnterOnSummaryTitle,
      },
    ]),
  );

  let touchStartX = 0;
  let touchStartY = 0;

  const domHandlers = Prec.high(
    EditorView.domEventHandlers({
      beforeinput(event, view) {
        if (view.composing) return false;
        if (
          event.inputType === "insertParagraph" ||
          event.inputType === "insertLineBreak"
        ) {
          if (handleEnterOnSummaryTitle(view)) {
            event.preventDefault();
            return true;
          }
        }
        return false;
      },
      // On phone (narrow layout), tapping anywhere on a toggle title flips open/closed
      // without opening the keyboard; on Windows, clicking the title places the cursor there.
      touchstart(event) {
        if (!isNarrowScreen()) return false;
        const target = event.target as HTMLElement | null;
        if (!target?.closest(".md-toggle-summary")) return false;
        if (
          target.closest(".md-toggle-arrow") ||
          target.closest(".md-toggle-menu-btn")
        ) {
          return false;
        }
        if (event.touches.length === 1) {
          touchStartX = event.touches[0].clientX;
          touchStartY = event.touches[0].clientY;
        }
        return false;
      },
      touchend(event, view) {
        if (!isNarrowScreen()) return false;
        const target = event.target as HTMLElement | null;
        if (
          target?.closest(".md-toggle-arrow") ||
          target?.closest(".md-toggle-menu-btn")
        ) {
          return false;
        }
        const summaryEl = target?.closest(
          ".md-toggle-summary",
        ) as HTMLElement | null;
        if (!summaryEl) return false;
        if (event.changedTouches.length !== 1) return false;
        const dx = Math.abs(event.changedTouches[0].clientX - touchStartX);
        const dy = Math.abs(event.changedTouches[0].clientY - touchStartY);
        if (dx < 10 && dy < 10) {
          const lineStr = summaryEl.dataset.toggleSummaryLine;
          const summaryLine = lineStr ? Number(lineStr) : NaN;
          if (Number.isInteger(summaryLine) && summaryLine >= 1) {
            event.preventDefault();
            view.dispatch({ effects: togglePeekEffect.of(summaryLine) });
            return true;
          }
        }
        return false;
      },
      click(event, view) {
        if (!isNarrowScreen()) return false;
        const target = event.target as HTMLElement | null;
        if (
          target?.closest(".md-toggle-arrow") ||
          target?.closest(".md-toggle-menu-btn")
        ) {
          return false;
        }
        const summaryEl = target?.closest(
          ".md-toggle-summary",
        ) as HTMLElement | null;
        if (!summaryEl) return false;
        const lineStr = summaryEl.dataset.toggleSummaryLine;
        const summaryLine = lineStr ? Number(lineStr) : NaN;
        if (Number.isInteger(summaryLine) && summaryLine >= 1) {
          event.preventDefault();
          view.dispatch({ effects: togglePeekEffect.of(summaryLine) });
          return true;
        }
        return false;
      },
    }),
  );

  const imeNewlineInput = EditorView.inputHandler.of((view, from, to, text) => {
    if (view.composing) return false;
    if (text !== "\n" || from !== to) return false;
    return handleEnterOnSummaryTitle(view);
  });

  return [toggleField, enterKeymap, domHandlers, imeNewlineInput];
}
