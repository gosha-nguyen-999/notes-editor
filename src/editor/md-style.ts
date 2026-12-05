import type { Extension, EditorState, Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";

export interface LineStyle {
  line: number;
  cls: string;
}

export interface MarkStyle {
  from: number;
  to: number;
  cls: string;
}

const LINE_NODE_CLASS: Record<string, string> = {
  ATXHeading1: "md-h1",
  ATXHeading2: "md-h2",
  ATXHeading3: "md-h3",
  ATXHeading4: "md-h3",
  ATXHeading5: "md-h3",
  ATXHeading6: "md-h3",
  Blockquote: "md-quote",
  HorizontalRule: "md-hr",
  FencedCode: "md-codeblock",
  CodeBlock: "md-codeblock",
};

const MARK_NODE_CLASS: Record<string, string> = {
  StrongEmphasis: "md-strong",
  Emphasis: "md-em",
  Strikethrough: "md-strike",
  InlineCode: "md-code",
  HeaderMark: "md-symbol",
  EmphasisMark: "md-symbol",
  StrikethroughMark: "md-symbol",
  CodeMark: "md-symbol",
  CodeInfo: "md-symbol",
  QuoteMark: "md-symbol",
};

const LINE_DECO_CACHE = new Map<string, Decoration>();
const MARK_DECO_CACHE = new Map<string, Decoration>();

function lineDecoration(cls: string): Decoration {
  let deco = LINE_DECO_CACHE.get(cls);
  if (!deco) {
    deco = Decoration.line({ class: cls });
    LINE_DECO_CACHE.set(cls, deco);
  }
  return deco;
}

function markDecoration(cls: string): Decoration {
  let deco = MARK_DECO_CACHE.get(cls);
  if (!deco) {
    deco = Decoration.mark({ class: cls });
    MARK_DECO_CACHE.set(cls, deco);
  }
  return deco;
}

/** The markdown language for the editor: GFM (markdown({ base: markdownLanguage }) from @codemirror/lang-markdown), so ~~strike~~ works. */
export function markdownExtension(): Extension {
  return markdown({ base: markdownLanguage });
}

function collectMarkdownStyles(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  ranges: readonly { from: number; to: number }[],
): { lines: LineStyle[]; marks: MarkStyle[] } {
  const doc = state.doc;
  const lineSeen = new Set<string>();
  const markSeen = new Set<string>();
  const lines: LineStyle[] = [];
  const marks: MarkStyle[] = [];

  for (const range of ranges) {
    const rangeFrom = Math.max(0, Math.min(range.from, doc.length));
    const rangeTo = Math.max(rangeFrom, Math.min(range.to, doc.length));

    tree.iterate({
      from: rangeFrom,
      to: rangeTo,
      enter(node) {
        const lineCls = LINE_NODE_CLASS[node.name];
        if (lineCls) {
          const nodeEnd =
            node.to > node.from && doc.lineAt(node.to).from === node.to
              ? node.to - 1
              : node.to;
          const clampedFrom = Math.max(node.from, rangeFrom);
          const clampedTo = Math.min(nodeEnd, rangeTo);
          if (clampedFrom <= clampedTo) {
            const firstLine = doc.lineAt(clampedFrom).number;
            const lastLine = doc.lineAt(clampedTo).number;
            for (let ln = firstLine; ln <= lastLine; ln++) {
              const key = `${ln}:${lineCls}`;
              if (!lineSeen.has(key)) {
                lineSeen.add(key);
                lines.push({ line: ln, cls: lineCls });
              }
            }
          }
        }

        const markCls = MARK_NODE_CLASS[node.name];
        if (markCls && node.from < node.to) {
          const key = `${node.from}:${node.to}:${markCls}`;
          if (!markSeen.has(key)) {
            markSeen.add(key);
            marks.push({ from: node.from, to: node.to, cls: markCls });
          }
        }
      },
    });
  }

  lines.sort((a, b) =>
    a.line !== b.line
      ? a.line - b.line
      : a.cls < b.cls
        ? -1
        : a.cls > b.cls
          ? 1
          : 0,
  );

  marks.sort((a, b) => {
    if (a.from !== b.from) return a.from - b.from;
    if (a.to !== b.to) return b.to - a.to;
    return a.cls < b.cls ? -1 : a.cls > b.cls ? 1 : 0;
  });

  return { lines, marks };
}

/** The styles for the whole document, from the syntax tree (use ensureSyntaxTree).
 *  lines: md-h1, md-h2, md-h3 (ATX headings; levels 4–6 use md-h3), md-quote, md-hr, md-codeblock (every line of a fenced or indented code block).
 *  marks: md-strong, md-em, md-strike, md-code (inline code) over the whole span, and md-symbol over each mark:
 *         HeaderMark, EmphasisMark, StrikethroughMark, CodeMark, CodeInfo, QuoteMark.
 *  Sorted: lines by line then cls; marks by from, then longer first, then cls. */
export function markdownStyles(state: EditorState): {
  lines: LineStyle[];
  marks: MarkStyle[];
} {
  const tree =
    ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
  return collectMarkdownStyles(state, tree, [
    { from: 0, to: state.doc.length },
  ]);
}

function buildVisibleDecorations(view: EditorView): DecorationSet {
  const ranges = view.visibleRanges;
  if (ranges.length === 0) return Decoration.none;

  let maxTo = 0;
  for (const r of ranges) {
    if (r.to > maxTo) maxTo = r.to;
  }

  const tree = ensureSyntaxTree(view.state, maxTo, 50) ?? syntaxTree(view.state);
  const { lines, marks } = collectMarkdownStyles(view.state, tree, ranges);

  const decos: Range<Decoration>[] = [];
  const doc = view.state.doc;

  for (const l of lines) {
    const lineInfo = doc.line(l.line);
    decos.push(lineDecoration(l.cls).range(lineInfo.from));
  }

  for (const m of marks) {
    decos.push(markDecoration(m.cls).range(m.from, m.to));
  }

  return Decoration.set(decos, true);
}

/** ViewPlugin extension applying markdown styling decorations to the visible ranges only. */
export function markdownStylePlugin(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildVisibleDecorations(view);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = buildVisibleDecorations(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );
}
