import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { Annotation, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";

const externalSync = Annotation.define<boolean>();

function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

export interface EditorHandle {
  /** Current document text in the editor, or null if not mounted. */
  getText(): string | null;
  /** Replace editor text after an external reload while preserving cursor position (clamped to end). */
  replaceExternalText(nextText: string): void;
}

interface EditorProps {
  /** Current page path; changing it resets the EditorState (fresh undo history per page). */
  pagePath: string;
  /** Initial document text loaded for `pagePath`. */
  initialText: string;
  /** Monotonic load token so reloading a page explicitly resets state when needed. */
  loadVersion: number;
  /** Called whenever the user edits the document. */
  onChange: (path: string, text: string) => void;
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  { pagePath, initialText, loadVersion, onChange },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const pagePathRef = useRef<string>(pagePath);
  const onChangeRef = useRef(onChange);

  pagePathRef.current = pagePath;
  onChangeRef.current = onChange;

  const createState = (doc: string) =>
    EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((tr) => tr.annotation(externalSync))) {
            return;
          }
          onChangeRef.current(pagePathRef.current, update.state.doc.toString());
        }),
      ],
    });

  useImperativeHandle(
    ref,
    () => ({
      getText() {
        return viewRef.current?.state.doc.toString() ?? null;
      },
      replaceExternalText(nextText: string) {
        const view = viewRef.current;
        if (!view) return;
        const current = view.state.doc.toString();
        if (current === nextText) return;
        const prevPos = view.state.selection.main.head;
        const nextPos = Math.min(prevPos, nextText.length);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: nextText },
          selection: { anchor: nextPos },
          annotations: externalSync.of(true),
        });
      },
    }),
    [],
  );

  // Mount single EditorView once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      state: createState(initialText),
      parent: host,
    });
    viewRef.current = view;

    if (!isAndroid()) {
      view.focus();
    }

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; subsequent page switches update state below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Replace EditorState whenever a fresh page open/load happens (loadVersion increments).
  // Renaming the open page or an ancestor updates `pagePath` without changing `loadVersion`,
  // preserving the editor state, cursor, and undo history while saving to the new path.
  const mountedVersionRef = useRef<number>(loadVersion);
  useEffect(() => {
    if (loadVersion === mountedVersionRef.current) return;
    mountedVersionRef.current = loadVersion;

    const view = viewRef.current;
    if (!view) return;
    view.setState(createState(initialText));
    view.scrollDOM.scrollTop = 0;

    if (!isAndroid()) {
      view.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadVersion]);

  return <div className="editor-host" ref={hostRef} />;
});
