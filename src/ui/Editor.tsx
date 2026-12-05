import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Annotation, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import type { PagePlace } from "../core/device-state";

const externalSync = Annotation.define<boolean>();

function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

export interface EditorHandle {
  /** Current document text in the editor, or null if not mounted. */
  getText(): string | null;
  /** Current cursor offset and scroll position, or null if not mounted. */
  getPlace(): PagePlace | null;
  /** Replace editor text after an external reload while preserving cursor position (clamped to end). */
  replaceExternalText(nextText: string): void;
}

interface EditorProps {
  /** Current page path; renaming updates it without resetting EditorState. */
  pagePath: string;
  /** Initial document text loaded for `pagePath`. */
  initialText: string;
  /** Cursor offset and scroll position to restore when this page loads. */
  initialPlace?: PagePlace | null;
  /** Monotonic load token so opening or reloading a page resets EditorState. */
  loadVersion: number;
  /** Called whenever the user edits the document. */
  onChange: (path: string, text: string) => void;
  /** Called when the user moves the cursor or scrolls. */
  onPlaceChange?: (path: string, place: PagePlace) => void;
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  { pagePath, initialText, initialPlace, loadVersion, onChange, onPlaceChange },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const pagePathRef = useRef<string>(pagePath);
  const onChangeRef = useRef(onChange);
  const onPlaceChangeRef = useRef(onPlaceChange);
  const restoringRef = useRef(false);
  const restoreSeqRef = useRef(0);

  pagePathRef.current = pagePath;
  onChangeRef.current = onChange;
  onPlaceChangeRef.current = onPlaceChange;

  const createState = (doc: string, place: PagePlace | null | undefined) => {
    const anchor = Math.min(
      Math.max(0, Math.floor(place?.cursor ?? 0)),
      doc.length,
    );
    return EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          const isExternal = update.transactions.some((tr) =>
            tr.annotation(externalSync),
          );
          if (update.docChanged && !isExternal) {
            onChangeRef.current(
              pagePathRef.current,
              update.state.doc.toString(),
            );
          }
          if (
            (update.selectionSet || update.docChanged) &&
            !isExternal &&
            !restoringRef.current
          ) {
            onPlaceChangeRef.current?.(pagePathRef.current, {
              cursor: update.state.selection.main.head,
              scrollTop: update.view.scrollDOM.scrollTop,
            });
          }
        }),
      ],
    });
  };

  const focusAndRestoreScroll = (
    view: EditorView,
    place: PagePlace | null | undefined,
  ) => {
    const targetScroll =
      place && Number.isFinite(place.scrollTop) && place.scrollTop > 0
        ? place.scrollTop
        : 0;
    const seq = ++restoreSeqRef.current;
    restoringRef.current = true;

    if (!isAndroid()) {
      view.focus();
    }

    view.scrollDOM.scrollTop = targetScroll;
    requestAnimationFrame(() => {
      if (viewRef.current !== view || restoreSeqRef.current !== seq) return;
      view.scrollDOM.scrollTop = targetScroll;
      requestAnimationFrame(() => {
        if (viewRef.current !== view || restoreSeqRef.current !== seq) return;
        view.scrollDOM.scrollTop = targetScroll;
        restoringRef.current = false;
      });
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      getText() {
        return viewRef.current?.state.doc.toString() ?? null;
      },
      getPlace() {
        const view = viewRef.current;
        if (!view) return null;
        return {
          cursor: view.state.selection.main.head,
          scrollTop: view.scrollDOM.scrollTop,
        };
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
      state: createState(initialText, initialPlace),
      parent: host,
    });
    viewRef.current = view;

    const onScroll = () => {
      if (restoringRef.current) return;
      onPlaceChangeRef.current?.(pagePathRef.current, {
        cursor: view.state.selection.main.head,
        scrollTop: view.scrollDOM.scrollTop,
      });
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });

    focusAndRestoreScroll(view, initialPlace);

    return () => {
      restoreSeqRef.current++;
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; subsequent page switches update state below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Replace EditorState whenever a fresh page open/load happens (loadVersion increments).
  // Renaming or moving the open page updates `pagePath` without changing `loadVersion`,
  // preserving the editor state, cursor, and undo history while saving to the new path.
  const mountedVersionRef = useRef<number>(loadVersion);
  useEffect(() => {
    if (loadVersion === mountedVersionRef.current) return;
    mountedVersionRef.current = loadVersion;

    const view = viewRef.current;
    if (!view) return;
    view.setState(createState(initialText, initialPlace));
    focusAndRestoreScroll(view, initialPlace);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadVersion]);

  return <div className="editor-host" ref={hostRef} />;
});
