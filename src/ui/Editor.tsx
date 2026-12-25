import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  keymap,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  isolateHistory,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { foldedRanges } from "@codemirror/language";
import { markdownExtension, markdownStylePlugin } from "../editor/md-style";
import {
  listIndent as indentListItem,
  listOutdent as outdentListItem,
} from "../editor/lists";
import {
  currentTextState,
  dispatchTextState,
  listEditingExtension,
} from "../editor/list-keymap";
import { checkboxExtension, toggleCheckboxes } from "../editor/checkboxes";
import { lineNavExtension } from "../editor/line-nav";
import { setListType, toggleInline } from "../editor/format";
import { formatShortcutsExtension } from "../editor/format-keymap";
import {
  keyboardInset,
  toolbarState,
  type ToolbarItem,
  type ToolbarState,
} from "../editor/toolbar";
import {
  buildFoldEffects,
  foldingExtension,
  getFoldKeys,
  unfoldEffectsForRange,
} from "../editor/folding-extension";
import {
  buildPeekEffect,
  getPeekKeys,
  openToggleEffectsForRange,
  registerToggleMenuHandler,
  runRemoveToggle,
  runSetToggleDefault,
  toggleBlocksExtension,
  toggleField,
  type ToggleMenuAnchor,
} from "../editor/toggles-extension";
import {
  linksExtension,
  openLinkFormForSelection,
  registerLinkUiHandlers,
  runApplyLink,
  type LinkFormRequest,
  type LinkPopupRequest,
} from "../editor/links-extension";
import {
  pageLinksExtension,
  registerPageLinkUiHandlers,
  runApplyPageLinkEdit,
  runApplyPageLinkPick,
  runRemovePageLink,
  setPageLinksTree,
  type PageLinkPickerRequest,
  type PageLinkPopupRequest,
} from "../editor/page-links-extension";
import {
  pagePickerResults,
  resolvePageTarget,
  type PagePickerItem,
} from "../editor/page-links-editor";
import {
  formatImageMarkdown,
  resolveAssetLink,
  savePageAsset,
} from "../core/attachments";
import {
  formatAssetEmbed,
  formatFileAttachmentError,
} from "../editor/attachments-editor";
import {
  attachmentsExtension,
  setAttachmentsPagePath,
} from "../editor/attachments-extension";
import {
  formatAttachmentError,
  insertImageBlock,
} from "../editor/images-editor";
import {
  ImagePreviewCache,
  imagesExtension,
  setImagesPagePath,
  type ImageLightboxRequest,
} from "../editor/images-extension";
import {
  registerTableUiHandlers,
  runTableMenuAction,
  tablesExtension,
  type TableMenuRequest,
} from "../editor/tables-extension";
import { pasteExtension } from "../editor/paste-extension";
import { isBlockedLink } from "../editor/links";
import {
  BLOCKED_LINK_MESSAGE,
  copyText,
  notesFileSystem,
  openAttachment,
  openExternal,
  pickAttachmentFiles,
  pickImageFiles,
  type PickedImageFile,
} from "../platform/index";
import {
  applySlashCommand,
  currentBlockType,
  filterSlashCommands,
  setBlockType,
  slashMenuTrigger,
  toggleInlineCode,
  type BlockType,
  type SlashCommand,
  type SlashCommandId,
  type SlashTrigger,
} from "../editor/text-menu";
import { EditorToolbar } from "./EditorToolbar";
import { ImageLightbox } from "./ImageLightbox";
import { LinkForm } from "./LinkForm";
import { LinkPopup } from "./LinkPopup";
import { PageLinkForm } from "./PageLinkForm";
import { PageLinkPicker } from "./PageLinkPicker";
import { PageLinkPopup } from "./PageLinkPopup";
import {
  SelectionMenu,
  type SelectionInlineAction,
} from "./SelectionMenu";
import { SlashMenu } from "./SlashMenu";
import { TableMenu } from "./TableMenu";
import { ToggleMenu } from "./ToggleMenu";
import { runWrapInToggle } from "../editor/toggles-extension";
import type { PagePlace } from "../core/device-state";
import type { FoldKey } from "../core/fold-state";
import type { PageLink } from "../core/page-links";
import type { TreeNode } from "../core/pages";
import type { Range } from "../core/search";

const externalSync = Annotation.define<boolean>();

export interface EditorMatchHighlight {
  matches: Range[];
  activeIndex: number;
  jumpSeq: number;
}

const setMatchHighlights = StateEffect.define<{
  matches: Range[];
  activeIndex: number;
}>();

const matchHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const eff of tr.effects) {
      if (eff.is(setMatchHighlights)) {
        const { matches, activeIndex } = eff.value;
        const docLen = tr.state.doc.length;
        const marks = matches
          .filter((m) => m.from >= 0 && m.to > m.from && m.to <= docLen)
          .map((m, idx) =>
            Decoration.mark({
              class:
                idx === activeIndex
                  ? "cm-search-match cm-search-match-current"
                  : "cm-search-match",
            }).range(m.from, m.to),
          );
        return Decoration.set(marks, true);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

function isTouchPhoneViewport(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (!coarse) return false;
  return Math.min(window.innerWidth, window.innerHeight) < 700;
}

const TOOLBAR_HEIGHT_PX = 48;
const EMPTY_TOOLBAR_STATE: ToolbarState = {
  inList: false,
  canOutdent: false,
  isCheck: false,
  inBold: false,
  inToggleTitle: false,
};

function toolbarStateEqual(
  a: ToolbarState & { canUndo: boolean },
  b: ToolbarState & { canUndo: boolean },
): boolean {
  return (
    a.inList === b.inList &&
    a.canOutdent === b.canOutdent &&
    a.isCheck === b.isCheck &&
    a.inBold === b.inBold &&
    a.inToggleTitle === b.inToggleTitle &&
    a.canUndo === b.canUndo
  );
}

export interface EditorHandle {
  /** Current document text in the editor, or null if not mounted. */
  getText(): string | null;
  /** Number of lines in the current document, or 0 if not mounted. */
  getLineCount(): number;
  /** Current main selection range and text, or null if not mounted. */
  getSelection(): { from: number; to: number; text: string } | null;
  /** Current cursor offset and scroll position, or null if not mounted. */
  getPlace(): PagePlace | null;
  /** Replace a single range in one undo step. */
  replaceRange(from: number, to: number, insert: string): void;
  /** Replace multiple non-overlapping ranges in a single change and undo step. */
  replaceRanges(ranges: readonly Range[], insert: string): void;
  /** Focus the editor. */
  focus(): void;
  /** Replace editor text after an external reload while preserving cursor position (clamped to end). */
  replaceExternalText(nextText: string): void;
  /** Save image files into the current page's `.assets/` folder and insert markdown embeds at cursor (or `atPos`). */
  insertImageFiles(
    files: readonly PickedImageFile[],
    atPos?: number,
  ): Promise<void>;
  /** Save general attachment files (images or other files) into `.assets/` and insert markdown embeds/links. */
  attachFiles(
    files: readonly PickedImageFile[],
    atPos?: number,
  ): Promise<void>;
}

interface EditorProps {
  /** Current page path; renaming updates it without resetting EditorState. */
  pagePath: string;
  /** Initial document text loaded for `pagePath`. */
  initialText: string;
  /** Cursor offset and scroll position to restore when this page loads. */
  initialPlace?: PagePlace | null;
  /** Saved fold keys to restore when this page loads (before cursor/scroll). */
  initialFolds?: readonly FoldKey[];
  /** Saved toggle peek keys to restore when this page loads (before cursor/scroll). */
  initialPeeks?: readonly FoldKey[];
  /** Monotonic load token so opening or reloading a page resets EditorState. */
  loadVersion: number;
  /** Active search matches on this page, if opened from search. */
  matchHighlight?: EditorMatchHighlight | null;
  /** Narrow (phone) layout flag for toggle menu sheet presentation. */
  narrow?: boolean;
  /** List indent size (2 or 4 spaces) from settings. */
  listIndent?: 2 | 4;
  /** Resolved shortcut map (normalized key -> command id). */
  shortcutsByKey: ReadonlyMap<string, string>;
  /** Current page tree for resolving and picking `[[Page links]]`. */
  tree?: TreeNode[];
  /** Recent page paths (most recent first) for `[[` picker ordering. */
  recentPages?: string[];
  /** Open (or create and open) the target of a `[[Page link]]`. */
  onOpenPageLink?: (target: string) => void;
  /** Called whenever the user edits the document. */
  onChange: (path: string, text: string) => void;
  /** Called when the user moves the cursor or scrolls. */
  onPlaceChange?: (path: string, place: PagePlace) => void;
  /** Called when folded ranges change. */
  onFoldsChange?: (path: string, keys: FoldKey[]) => void;
  /** Called when toggle peeks change. */
  onPeeksChange?: (path: string, keys: FoldKey[]) => void;
  /** Called after saving one or more page assets so sync picks up `.assets/` changes. */
  onAssetAdded?: () => void;
  /** Show a non-blocking user notice toast (e.g. oversized or unsupported image). */
  onNotice?: (message: string) => void;
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  {
    pagePath,
    initialText,
    initialPlace,
    initialFolds,
    initialPeeks,
    loadVersion,
    matchHighlight,
    narrow = false,
    listIndent = 2,
    shortcutsByKey,
    tree = [],
    recentPages = [],
    onOpenPageLink,
    onChange,
    onPlaceChange,
    onFoldsChange,
    onPeeksChange,
    onAssetAdded,
    onNotice,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const pagePathRef = useRef<string>(pagePath);
  const onChangeRef = useRef(onChange);
  const onPlaceChangeRef = useRef(onPlaceChange);
  const onFoldsChangeRef = useRef(onFoldsChange);
  const onPeeksChangeRef = useRef(onPeeksChange);
  const onAssetAddedRef = useRef(onAssetAdded);
  onAssetAddedRef.current = onAssetAdded;
  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;
  const onOpenPageLinkRef = useRef(onOpenPageLink);
  onOpenPageLinkRef.current = onOpenPageLink;
  const imageCacheRef = useRef<ImagePreviewCache>(new ImagePreviewCache());
  const [lightbox, setLightbox] = useState<ImageLightboxRequest | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const treeRef = useRef<TreeNode[]>(tree);
  treeRef.current = tree;
  const shortcutsByKeyRef = useRef(shortcutsByKey);
  shortcutsByKeyRef.current = shortcutsByKey;
  const listIndentRef = useRef(listIndent);
  listIndentRef.current = listIndent;
  const listEditingCompartmentRef = useRef(new Compartment());
  const restoringRef = useRef(false);
  const restoreSeqRef = useRef(0);
  const lastJumpSeqRef = useRef<number>(-1);
  const [toggleMenu, setToggleMenu] = useState<ToggleMenuAnchor | null>(null);
  const [tableMenu, setTableMenu] = useState<TableMenuRequest | null>(null);
  const [linkPopup, setLinkPopup] = useState<LinkPopupRequest | null>(null);
  const [linkForm, setLinkForm] = useState<LinkFormRequest | null>(null);
  const [pageLinkPopup, setPageLinkPopup] =
    useState<PageLinkPopupRequest | null>(null);
  const [pageLinkForm, setPageLinkForm] = useState<{
    existing: PageLink;
    anchor: { x: number; y: number };
  } | null>(null);
  const [pageLinkPicker, setPageLinkPicker] =
    useState<PageLinkPickerRequest | null>(null);
  const [pickerHighlight, setPickerHighlight] = useState(0);
  const dismissedTriggerKeyRef = useRef<string | null>(null);
  const [slashMenu, setSlashMenu] = useState<{
    trigger: SlashTrigger;
    anchor: { x: number; y: number };
  } | null>(null);
  const [slashHighlight, setSlashHighlight] = useState(0);
  const dismissedSlashKeyRef = useRef<string | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<{
    anchor: { centerX: number; top: number; bottom: number };
    blockType: BlockType;
    multiLine: boolean;
  } | null>(null);
  const [selectionDismissed, setSelectionDismissed] = useState(false);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);

  const slashItems = useMemo<SlashCommand[]>(() => {
    if (!slashMenu) return [];
    return filterSlashCommands(slashMenu.trigger.query);
  }, [slashMenu]);

  const slashStateRef = useRef<{
    menu: { trigger: SlashTrigger; anchor: { x: number; y: number } } | null;
    items: SlashCommand[];
    highlight: number;
  }>({ menu: null, items: [], highlight: 0 });
  slashStateRef.current = {
    menu: slashMenu,
    items: slashItems,
    highlight: slashHighlight,
  };

  useEffect(() => {
    setSlashHighlight(0);
  }, [slashMenu?.trigger.from, slashMenu?.trigger.query]);

  const pickerItems = useMemo<PagePickerItem[]>(() => {
    if (!pageLinkPicker) return [];
    return pagePickerResults(
      tree,
      pageLinkPicker.trigger.query,
      recentPages,
      pagePath,
    );
  }, [pageLinkPicker, tree, recentPages, pagePath]);

  const pickerStateRef = useRef<{
    picker: PageLinkPickerRequest | null;
    items: PagePickerItem[];
    highlight: number;
  }>({ picker: null, items: [], highlight: 0 });
  pickerStateRef.current = {
    picker: pageLinkPicker,
    items: pickerItems,
    highlight: pickerHighlight,
  };

  useEffect(() => {
    setPickerHighlight(0);
  }, [pageLinkPicker?.trigger.from, pageLinkPicker?.trigger.query]);
  const noticeTimerRef = useRef<number | null>(null);
  const [editorFocused, setEditorFocused] = useState(false);
  const [toolbarInfo, setToolbarInfo] = useState<
    ToolbarState & { canUndo: boolean }
  >(() => ({ ...EMPTY_TOOLBAR_STATE, canUndo: false }));
  const [keyboardMetrics, setKeyboardMetrics] = useState<{
    open: boolean;
    bottomOffset: number;
  }>({ open: false, bottomOffset: 0 });
  const baselineHeightByWidthRef = useRef<Map<number, number>>(new Map());

  const refreshToolbarFromView = (view: EditorView) => {
    const { state } = currentTextState(view);
    const next: ToolbarState & { canUndo: boolean } = {
      ...toolbarState(state),
      canUndo: undoDepth(view.state) > 0,
    };
    setToolbarInfo((prev) => (toolbarStateEqual(prev, next) ? prev : next));
  };

  const handleToolbarAction = (item: ToolbarItem) => {
    const view = viewRef.current;
    if (!view || view.composing) return;

    const { state, reversed } = currentTextState(view);
    const indentUnit = "\t";
    switch (item) {
      case "outdent": {
        const next = outdentListItem(state, indentUnit);
        if (next) {
          dispatchTextState(view, state.doc, next, reversed, "input.outdent");
        }
        break;
      }
      case "indent": {
        const next = indentListItem(state, indentUnit);
        if (next) {
          dispatchTextState(view, state.doc, next, reversed, "input.indent");
        }
        break;
      }
      case "checkbox": {
        const tb = toolbarState(state);
        const next = tb.isCheck
          ? toggleCheckboxes(state)
          : setListType(state, "check");
        if (next) {
          dispatchTextState(view, state.doc, next, reversed, "input");
        }
        break;
      }
      case "bold": {
        const next = toggleInline(state, "**");
        if (next) {
          dispatchTextState(view, state.doc, next, reversed, "input");
        }
        break;
      }
      case "link": {
        openLinkFormForSelection(view);
        break;
      }
      case "toggle": {
        const tb = toolbarState(state);
        if (!tb.inToggleTitle) {
          runWrapInToggle(view);
        }
        break;
      }
      case "undo": {
        undo(view);
        break;
      }
    }
    refreshToolbarFromView(view);
  };

  const showLinkNotice = (msg: string) => {
    setLinkNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setLinkNotice(null);
    }, 4000);
  };

  const handleOpenExternalLink = async (href: string) => {
    if (isBlockedLink(href)) {
      showLinkNotice(BLOCKED_LINK_MESSAGE);
      return;
    }
    setLinkNotice(null);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    try {
      await openExternal(href);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : typeof err === "string" && err
            ? err
            : BLOCKED_LINK_MESSAGE;
      showLinkNotice(msg);
    }
  };

  pagePathRef.current = pagePath;
  onChangeRef.current = onChange;
  onPlaceChangeRef.current = onPlaceChange;
  onFoldsChangeRef.current = onFoldsChange;
  onPeeksChangeRef.current = onPeeksChange;

  const handleOpenAttachment = async (repoPath: string) => {
    try {
      await openAttachment(repoPath);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : typeof err === "string" && err
            ? err
            : "Couldn't open attachment.";
      onNoticeRef.current?.(msg);
    }
  };

  const insertPickedFilesImpl = async (
    files: readonly PickedImageFile[],
    imagesOnly: boolean,
    atPos?: number,
  ) => {
    const targetPage = pagePathRef.current;
    if (!targetPage || files.length === 0) return;

    const fs = notesFileSystem();
    const embeds: string[] = [];
    let firstError: string | null = null;

    for (const file of files) {
      try {
        const saved = await savePageAsset({
          fs,
          pagePath: targetPage,
          bytes: file.bytes,
          fileName: file.name || undefined,
          mimeType: file.type,
          imagesOnly,
        });
        imageCacheRef.current.invalidate(saved.repoPath);
        embeds.push(
          imagesOnly
            ? formatImageMarkdown(targetPage, saved.fileName)
            : formatAssetEmbed(targetPage, saved.fileName),
        );
      } catch (err: unknown) {
        if (firstError === null) {
          firstError = imagesOnly
            ? formatAttachmentError(err)
            : formatFileAttachmentError(err);
        }
      }
    }

    if (firstError !== null) {
      onNoticeRef.current?.(firstError);
    }

    if (embeds.length === 0) return;

    onAssetAddedRef.current?.();

    const view = viewRef.current;
    if (!view || pagePathRef.current !== targetPage) return;

    const { state } = currentTextState(view);
    const baseState =
      atPos !== undefined
        ? {
            doc: state.doc,
            from: Math.max(0, Math.min(atPos, state.doc.length)),
            to: Math.max(0, Math.min(atPos, state.doc.length)),
          }
        : state;
    const next = insertImageBlock(baseState, embeds);
    dispatchTextState(view, baseState.doc, next, false, "input.paste");
    view.focus();
  };

  const insertBrowserFiles = async (files: readonly File[], atPos?: number) => {
    if (files.length === 0) return;
    const picked: PickedImageFile[] = [];
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        picked.push({
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(buf),
        });
      } catch (err: unknown) {
        onNoticeRef.current?.(formatFileAttachmentError(err));
      }
    }
    if (picked.length > 0) {
      await insertPickedFilesImpl(picked, false, atPos);
    }
  };

  const refreshSlashMenuFromView = (view: EditorView) => {
    const sel = view.state.selection.main;
    if (!view.hasFocus || !sel.empty) {
      setSlashMenu(null);
      return;
    }
    const trigger = slashMenuTrigger(view.state.doc.toString(), sel.head);
    if (!trigger) {
      dismissedSlashKeyRef.current = null;
      setSlashMenu(null);
      return;
    }
    const key = `${trigger.from}:${trigger.query}`;
    if (dismissedSlashKeyRef.current === key) {
      return;
    }
    dismissedSlashKeyRef.current = null;
    const coords =
      view.coordsAtPos(trigger.from) ?? view.coordsAtPos(trigger.to);
    const viewRect = view.dom.getBoundingClientRect();
    const anchor = coords
      ? { x: coords.left, y: coords.bottom + 4 }
      : { x: viewRect.left + 16, y: viewRect.top + 48 };
    setLinkPopup(null);
    setPageLinkPopup(null);
    setSlashMenu({ trigger, anchor });
  };

  const refreshSelectionMenuFromView = (view: EditorView) => {
    if (isAndroid() || isTouchPhoneViewport() || !view.hasFocus) {
      setSelectionMenu(null);
      return;
    }
    const sel = view.state.selection.main;
    if (sel.empty) {
      setSelectionMenu(null);
      return;
    }
    const cFrom = view.coordsAtPos(sel.from);
    const cTo = view.coordsAtPos(sel.to);
    if (!cFrom && !cTo) {
      setSelectionMenu(null);
      return;
    }
    let anchor: { centerX: number; top: number; bottom: number };
    if (cFrom && cTo && Math.abs(cFrom.top - cTo.top) < 12) {
      anchor = {
        centerX: (cFrom.left + cTo.right) / 2,
        top: Math.min(cFrom.top, cTo.top),
        bottom: Math.max(cFrom.bottom, cTo.bottom),
      };
    } else if (cFrom) {
      const contentRight = view.contentDOM.getBoundingClientRect().right;
      anchor = {
        centerX: (cFrom.left + Math.min(cFrom.left + 220, contentRight)) / 2,
        top: cFrom.top,
        bottom: cFrom.bottom,
      };
    } else {
      anchor = {
        centerX: cTo!.left,
        top: cTo!.top,
        bottom: cTo!.bottom,
      };
    }
    const { state } = currentTextState(view);
    const multiLine = view.state.doc.sliceString(sel.from, sel.to).includes("\n");
    const blockType = currentBlockType(state);
    setSelectionMenu({ anchor, blockType, multiLine });
  };

  const handleSlashPick = (
    view: EditorView,
    trigger: SlashTrigger,
    commandId: SlashCommandId,
  ) => {
    const { state } = currentTextState(view);
    const next = applySlashCommand(state, trigger, commandId);
    dispatchTextState(view, state.doc, next, false, "input");
    dismissedSlashKeyRef.current = null;
    setSlashMenu(null);

    if (commandId === "image") {
      void pickImageFiles().then((files) => {
        if (files.length > 0) {
          void insertPickedFilesImpl(files, true, next.from);
        }
      });
    } else if (commandId === "file") {
      void pickAttachmentFiles().then((files) => {
        if (files.length > 0) {
          void insertPickedFilesImpl(files, false, next.from);
        }
      });
    } else {
      view.focus();
    }
  };

  const handleSelectionBlockType = (type: BlockType) => {
    const view = viewRef.current;
    if (!view || view.composing) return;
    const { state, reversed } = currentTextState(view);
    const next = setBlockType(state, type);
    dispatchTextState(view, state.doc, next, reversed, "input");
    refreshSelectionMenuFromView(view);
  };

  const handleSelectionInline = (action: SelectionInlineAction) => {
    const view = viewRef.current;
    if (!view || view.composing) return;
    if (action === "link") {
      openLinkFormForSelection(view);
      return;
    }
    const { state, reversed } = currentTextState(view);
    const next =
      action === "bold"
        ? toggleInline(state, "**")
        : action === "italic"
          ? toggleInline(state, "*")
          : action === "strike"
            ? toggleInline(state, "~~")
            : toggleInlineCode(state);
    if (next) {
      dispatchTextState(view, state.doc, next, reversed, "input");
      refreshSelectionMenuFromView(view);
    }
  };

  const createState = (doc: string, place: PagePlace | null | undefined) => {
    const anchor = Math.min(
      Math.max(0, Math.floor(place?.cursor ?? 0)),
      doc.length,
    );
    return EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        Prec.high(
          keymap.of([
            {
              key: "Escape",
              run: () => {
                const cur = slashStateRef.current;
                if (!cur.menu) return false;
                dismissedSlashKeyRef.current = `${cur.menu.trigger.from}:${cur.menu.trigger.query}`;
                setSlashMenu(null);
                return true;
              },
            },
            {
              key: "ArrowDown",
              run: () => {
                const cur = slashStateRef.current;
                if (!cur.menu) return false;
                if (cur.items.length > 0) {
                  setSlashHighlight((idx) => (idx + 1) % cur.items.length);
                }
                return true;
              },
            },
            {
              key: "ArrowUp",
              run: () => {
                const cur = slashStateRef.current;
                if (!cur.menu) return false;
                if (cur.items.length > 0) {
                  setSlashHighlight(
                    (idx) => (idx - 1 + cur.items.length) % cur.items.length,
                  );
                }
                return true;
              },
            },
            {
              key: "Enter",
              run: (view) => {
                const cur = slashStateRef.current;
                if (!cur.menu) return false;
                if (cur.items.length === 0) {
                  dismissedSlashKeyRef.current = `${cur.menu.trigger.from}:${cur.menu.trigger.query}`;
                  setSlashMenu(null);
                  return false;
                }
                const chosen =
                  cur.items[Math.min(cur.highlight, cur.items.length - 1)];
                if (chosen) {
                  handleSlashPick(view, cur.menu.trigger, chosen.id);
                }
                return true;
              },
            },
            {
              key: "Tab",
              run: (view) => {
                const cur = slashStateRef.current;
                if (!cur.menu) return false;
                if (cur.items.length === 0) return true;
                const chosen =
                  cur.items[Math.min(cur.highlight, cur.items.length - 1)];
                if (chosen) {
                  handleSlashPick(view, cur.menu.trigger, chosen.id);
                }
                return true;
              },
            },
          ]),
        ),
        history(),
        drawSelection(),
        listEditingCompartmentRef.current.of(
          listEditingExtension("\t", listIndentRef.current),
        ),
        formatShortcutsExtension(() => shortcutsByKeyRef.current),
        lineNavExtension(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdownExtension(),
        markdownStylePlugin(),
        pasteExtension((files) => {
          void insertBrowserFiles(files);
        }),
        imagesExtension(
          pagePathRef.current,
          imageCacheRef.current,
          (req) => setLightbox(req),
        ),
        attachmentsExtension(pagePathRef.current, (repoPath) => {
          void handleOpenAttachment(repoPath);
        }),
        linksExtension(),
        pageLinksExtension(treeRef.current),
        checkboxExtension(),
        toggleBlocksExtension(),
        tablesExtension(),
        foldingExtension(),
        EditorView.lineWrapping,
        matchHighlightField,
        EditorView.updateListener.of((update) => {
          const isExternal = update.transactions.some((tr) =>
            tr.annotation(externalSync),
          );
          if (update.docChanged || update.selectionSet) {
            refreshToolbarFromView(update.view);
            refreshSlashMenuFromView(update.view);
            const prevSel = update.startState.selection.main;
            const nextSel = update.state.selection.main;
            if (prevSel.from !== nextSel.from || prevSel.to !== nextSel.to) {
              setSelectionDismissed(false);
            }
            refreshSelectionMenuFromView(update.view);
          }
          if (update.focusChanged) {
            setEditorFocused(update.view.hasFocus);
            if (update.view.hasFocus) {
              refreshToolbarFromView(update.view);
            } else {
              setSlashMenu(null);
              setSelectionMenu(null);
            }
          }
          if (update.docChanged) {
            setLinkPopup(null);
            setPageLinkPopup(null);
          }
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
          const foldsChanged =
            foldedRanges(update.state) !== foldedRanges(update.startState);
          if (
            !isExternal &&
            !restoringRef.current &&
            (foldsChanged ||
              (update.docChanged && foldedRanges(update.state).size > 0))
          ) {
            onFoldsChangeRef.current?.(
              pagePathRef.current,
              getFoldKeys(update.state),
            );
          }
          const prevPeeks = update.startState.field(
            toggleField,
            false,
          )?.peekedSummaryLines;
          const nextPeeks = update.state.field(
            toggleField,
            false,
          )?.peekedSummaryLines;
          if (!isExternal && !restoringRef.current && prevPeeks !== nextPeeks) {
            onPeeksChangeRef.current?.(
              pagePathRef.current,
              getPeekKeys(update.state),
            );
          }
        }),
      ],
    });
  };

  const applyMatchHighlight = (
    view: EditorView,
    hl: EditorMatchHighlight | null | undefined,
    forceJump: boolean,
  ) => {
    const matches = hl?.matches ?? [];
    const activeIndex = hl?.activeIndex ?? -1;
    const shouldJump =
      hl !== null &&
      hl !== undefined &&
      (forceJump || hl.jumpSeq !== lastJumpSeqRef.current);

    if (hl) {
      lastJumpSeqRef.current = hl.jumpSeq;
    } else {
      lastJumpSeqRef.current = -1;
    }

    const active =
      activeIndex >= 0 && activeIndex < matches.length
        ? matches[activeIndex]
        : null;
    const docLen = view.state.doc.length;

    if (shouldJump && active && active.from >= 0 && active.to <= docLen) {
      const unfoldEffects = unfoldEffectsForRange(
        view.state,
        active.from,
        active.to,
      );
      const toggleOpenEffects = openToggleEffectsForRange(
        view.state,
        active.from,
        active.to,
      );
      view.dispatch({
        selection: EditorSelection.range(active.from, active.to),
        effects: [
          ...toggleOpenEffects,
          ...unfoldEffects,
          setMatchHighlights.of({ matches, activeIndex }),
          EditorView.scrollIntoView(
            EditorSelection.range(active.from, active.to),
            { y: "center" },
          ),
        ],
        annotations: externalSync.of(true),
      });
      if (toggleOpenEffects.length > 0) {
        onPeeksChangeRef.current?.(
          pagePathRef.current,
          getPeekKeys(view.state),
        );
      }
      // Re-scroll after layout finishes on freshly loaded pages
      requestAnimationFrame(() => {
        if (viewRef.current !== view) return;
        const curLen = view.state.doc.length;
        if (active.from >= 0 && active.to <= curLen) {
          view.dispatch({
            effects: EditorView.scrollIntoView(
              EditorSelection.range(active.from, active.to),
              { y: "center" },
            ),
            annotations: externalSync.of(true),
          });
        }
      });
    } else {
      view.dispatch({
        effects: setMatchHighlights.of({ matches, activeIndex }),
        annotations: externalSync.of(true),
      });
    }
  };

  const applyInitialFoldsAndPeeks = (
    view: EditorView,
    doc: string,
    folds: readonly FoldKey[] | undefined,
    peeks: readonly FoldKey[] | undefined,
  ) => {
    const effects: StateEffect<unknown>[] = [];
    if (peeks && peeks.length > 0) {
      const peekEff = buildPeekEffect(doc, peeks);
      if (peekEff) effects.push(peekEff);
    }
    if (folds && folds.length > 0) {
      effects.push(...buildFoldEffects(doc, folds));
    }
    if (effects.length === 0) return;
    view.dispatch({
      effects,
      annotations: externalSync.of(true),
    });
  };

  const focusAndRestoreScroll = (
    view: EditorView,
    doc: string,
    folds: readonly FoldKey[] | undefined,
    peeks: readonly FoldKey[] | undefined,
    place: PagePlace | null | undefined,
    hl: EditorMatchHighlight | null | undefined,
  ) => {
    if (!isAndroid()) {
      view.focus();
    }

    const targetScroll =
      place && Number.isFinite(place.scrollTop) && place.scrollTop > 0
        ? place.scrollTop
        : 0;
    const seq = ++restoreSeqRef.current;
    restoringRef.current = true;

    const applyAndRestore = () => {
      applyInitialFoldsAndPeeks(view, doc, folds, peeks);
      if (hl && hl.matches.length > 0 && hl.activeIndex >= 0) {
        restoringRef.current = false;
        applyMatchHighlight(view, hl, true);
        return;
      }
      view.scrollDOM.scrollTop = targetScroll;
      requestAnimationFrame(() => {
        if (viewRef.current !== view || restoreSeqRef.current !== seq) return;
        view.scrollDOM.scrollTop = targetScroll;
        restoringRef.current = false;
      });
    };

    // Wait one animation frame so CodeMirror measures styled heading heights
    // before folding them (otherwise folded headings keep defaultLineHeight
    // and shift subsequent gutter arrows upward).
    requestAnimationFrame(() => {
      if (viewRef.current !== view || restoreSeqRef.current !== seq) return;
      applyAndRestore();
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      getText() {
        return viewRef.current?.state.doc.toString() ?? null;
      },
      getLineCount() {
        return viewRef.current?.state.doc.lines ?? 0;
      },
      getSelection() {
        const view = viewRef.current;
        if (!view) return null;
        const main = view.state.selection.main;
        return {
          from: main.from,
          to: main.to,
          text: view.state.doc.sliceString(main.from, main.to),
        };
      },
      getPlace() {
        const view = viewRef.current;
        if (!view) return null;
        return {
          cursor: view.state.selection.main.head,
          scrollTop: view.scrollDOM.scrollTop,
        };
      },
      replaceRange(from: number, to: number, insert: string) {
        const view = viewRef.current;
        if (!view) return;
        const docLen = view.state.doc.length;
        const clampedFrom = Math.max(0, Math.min(from, docLen));
        const clampedTo = Math.max(clampedFrom, Math.min(to, docLen));
        view.dispatch({
          changes: { from: clampedFrom, to: clampedTo, insert },
          selection: { anchor: clampedFrom + insert.length },
          scrollIntoView: true,
          userEvent: "input",
          annotations: isolateHistory.of("full"),
        });
      },
      replaceRanges(ranges: readonly Range[], insert: string) {
        const view = viewRef.current;
        if (!view || ranges.length === 0) return;
        const docLen = view.state.doc.length;
        const changes = ranges
          .filter((r) => r.from >= 0 && r.to <= docLen && r.from <= r.to)
          .map((r) => ({ from: r.from, to: r.to, insert }));
        if (changes.length === 0) return;
        view.dispatch({
          changes,
          userEvent: "input",
          annotations: isolateHistory.of("full"),
        });
      },
      focus() {
        viewRef.current?.focus();
      },
      replaceExternalText(nextText: string) {
        const view = viewRef.current;
        if (!view) return;
        const current = view.state.doc.toString();
        if (current === nextText) return;
        const prevFoldKeys = getFoldKeys(view.state);
        const prevPeekKeys = getPeekKeys(view.state);
        const prevPos = view.state.selection.main.head;
        const nextPos = Math.min(prevPos, nextText.length);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: nextText },
          selection: { anchor: nextPos },
          annotations: externalSync.of(true),
        });
        if (prevFoldKeys.length > 0 || prevPeekKeys.length > 0) {
          requestAnimationFrame(() => {
            if (viewRef.current !== view) return;
            const currentDoc = view.state.doc.toString();
            const effects: StateEffect<unknown>[] = [];
            if (prevPeekKeys.length > 0) {
              const peekEff = buildPeekEffect(currentDoc, prevPeekKeys);
              if (peekEff) effects.push(peekEff);
            }
            if (prevFoldKeys.length > 0) {
              effects.push(...buildFoldEffects(currentDoc, prevFoldKeys));
            }
            if (effects.length > 0) {
              view.dispatch({
                effects,
                annotations: externalSync.of(true),
              });
            }
            if (prevFoldKeys.length > 0) {
              onFoldsChangeRef.current?.(
                pagePathRef.current,
                getFoldKeys(view.state),
              );
            }
            if (prevPeekKeys.length > 0) {
              onPeeksChangeRef.current?.(
                pagePathRef.current,
                getPeekKeys(view.state),
              );
            }
          });
        }
      },
      async insertImageFiles(
        files: readonly PickedImageFile[],
        atPos?: number,
      ) {
        await insertPickedFilesImpl(files, true, atPos);
      },
      async attachFiles(files: readonly PickedImageFile[], atPos?: number) {
        await insertPickedFilesImpl(files, false, atPos);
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
    registerToggleMenuHandler(view, (info) => setToggleMenu(info));
    registerTableUiHandlers(view, {
      onOpenLink: (href) => {
        void handleOpenExternalLink(href);
      },
      onOpenPageLink: (target) => {
        onOpenPageLinkRef.current?.(target);
      },
      onOpenMenu: (req) => {
        setToggleMenu(null);
        setLinkPopup(null);
        setPageLinkPopup(null);
        setSlashMenu(null);
        setTableMenu(req);
      },
    });
    registerLinkUiHandlers(view, {
      onOpenPopup: (req) => {
        if (resolveAssetLink(pagePathRef.current, req.link.url) !== null) {
          return;
        }
        setLinkForm(null);
        setPageLinkPopup(null);
        setPageLinkForm(null);
        setLinkPopup(req);
      },
      onClosePopup: () => setLinkPopup(null),
      onOpenForm: (req) => {
        setLinkPopup(null);
        setPageLinkPopup(null);
        setPageLinkForm(null);
        setLinkForm(req);
      },
      onOpenLink: (href) => {
        if (resolveAssetLink(pagePathRef.current, href) !== null) {
          return;
        }
        void handleOpenExternalLink(href);
      },
    });
    registerPageLinkUiHandlers(view, {
      onOpenPopup: (req) => {
        setLinkPopup(null);
        setLinkForm(null);
        setPageLinkForm(null);
        setPageLinkPicker(null);
        setPageLinkPopup(req);
      },
      onClosePopup: () => setPageLinkPopup(null),
      onOpenOrCreatePage: (target) => {
        onOpenPageLinkRef.current?.(target);
      },
      onPickerTrigger: (req) => {
        if (!req) {
          dismissedTriggerKeyRef.current = null;
          setPageLinkPicker(null);
          return;
        }
        const key = `${req.trigger.from}:${req.trigger.query}`;
        if (dismissedTriggerKeyRef.current === key) {
          return;
        }
        dismissedTriggerKeyRef.current = null;
        setLinkPopup(null);
        setPageLinkPopup(null);
        setPageLinkPicker(req);
      },
      onPickerKey: (key) => {
        const cur = pickerStateRef.current;
        if (!cur.picker) return false;
        if (key === "Escape") {
          dismissedTriggerKeyRef.current = `${cur.picker.trigger.from}:${cur.picker.trigger.query}`;
          setPageLinkPicker(null);
          return true;
        }
        if (key === "ArrowDown") {
          if (cur.items.length > 0) {
            setPickerHighlight((idx) => (idx + 1) % cur.items.length);
          }
          return true;
        }
        if (key === "ArrowUp") {
          if (cur.items.length > 0) {
            setPickerHighlight(
              (idx) => (idx - 1 + cur.items.length) % cur.items.length,
            );
          }
          return true;
        }
        if (key === "Enter" || key === "Tab") {
          if (cur.items.length === 0) {
            if (key === "Enter") {
              dismissedTriggerKeyRef.current = `${cur.picker.trigger.from}:${cur.picker.trigger.query}`;
              setPageLinkPicker(null);
              return false;
            }
            return true;
          }
          const chosen =
            cur.items[Math.min(cur.highlight, cur.items.length - 1)];
          if (chosen) {
            runApplyPageLinkPick(view, cur.picker.trigger, chosen.path);
          }
          dismissedTriggerKeyRef.current = null;
          setPageLinkPicker(null);
          return true;
        }
        return false;
      },
    });

    const onScroll = () => {
      setLinkPopup(null);
      setPageLinkPopup(null);
      setPageLinkPicker(null);
      setSlashMenu(null);
      setSelectionMenu(null);
      setTableMenu(null);
      if (restoringRef.current) return;
      onPlaceChangeRef.current?.(pagePathRef.current, {
        cursor: view.state.selection.main.head,
        scrollTop: view.scrollDOM.scrollTop,
      });
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });

    focusAndRestoreScroll(
      view,
      initialText,
      initialFolds,
      initialPeeks,
      initialPlace,
      matchHighlight,
    );

    return () => {
      restoreSeqRef.current++;
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      registerToggleMenuHandler(view, null);
      registerTableUiHandlers(view, null);
      setTableMenu(null);
      registerLinkUiHandlers(view, null);
      registerPageLinkUiHandlers(view, null);
      imageCacheRef.current.clear();
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; subsequent page switches update state below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Replace EditorState whenever a fresh page open/load happens (loadVersion increments).
  const mountedVersionRef = useRef<number>(loadVersion);
  useEffect(() => {
    if (loadVersion === mountedVersionRef.current) return;
    mountedVersionRef.current = loadVersion;

    const view = viewRef.current;
    if (!view) return;
    setToggleMenu(null);
    setTableMenu(null);
    setLinkPopup(null);
    setLinkForm(null);
    setPageLinkPopup(null);
    setPageLinkForm(null);
    setPageLinkPicker(null);
    setSlashMenu(null);
    setSelectionMenu(null);
    setSelectionDismissed(false);
    setLightbox(null);
    imageCacheRef.current.clear();
    dismissedTriggerKeyRef.current = null;
    dismissedSlashKeyRef.current = null;
    view.setState(createState(initialText, initialPlace));
    focusAndRestoreScroll(
      view,
      initialText,
      initialFolds,
      initialPeeks,
      initialPlace,
      matchHighlight,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadVersion]);

  // Track Android / touch-phone soft keyboard height via visualViewport resize/scroll
  // (plus adjustResize fallback when Android shrinks window.innerHeight with the keyboard).
  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateKeyboard = () => {
      if (!isTouchPhoneViewport()) {
        setKeyboardMetrics((prev) =>
          prev.open || prev.bottomOffset !== 0
            ? { open: false, bottomOffset: 0 }
            : prev,
        );
        return;
      }

      const wKey = Math.round(window.innerWidth);
      const map = baselineHeightByWidthRef.current;
      const prevMax = map.get(wKey) ?? 0;
      if (window.innerHeight > prevMax) {
        map.set(wKey, window.innerHeight);
      }
      const baseline = map.get(wKey) ?? window.innerHeight;

      const vv = window.visualViewport;
      const inset = vv
        ? keyboardInset(window.innerHeight, vv.height, vv.offsetTop)
        : 0;
      const resizedBy = Math.max(0, Math.round(baseline - window.innerHeight));

      if (inset > 0) {
        setKeyboardMetrics((prev) =>
          prev.open && prev.bottomOffset === inset
            ? prev
            : { open: true, bottomOffset: inset },
        );
      } else if (editorFocused && resizedBy > 120) {
        setKeyboardMetrics((prev) =>
          prev.open && prev.bottomOffset === 0
            ? prev
            : { open: true, bottomOffset: 0 },
        );
      } else {
        setKeyboardMetrics((prev) =>
          prev.open || prev.bottomOffset !== 0
            ? { open: false, bottomOffset: 0 }
            : prev,
        );
      }
    };

    updateKeyboard();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", updateKeyboard);
    vv?.addEventListener("scroll", updateKeyboard);
    window.addEventListener("resize", updateKeyboard);
    window.addEventListener("orientationchange", updateKeyboard);
    return () => {
      vv?.removeEventListener("resize", updateKeyboard);
      vv?.removeEventListener("scroll", updateKeyboard);
      window.removeEventListener("resize", updateKeyboard);
      window.removeEventListener("orientationchange", updateKeyboard);
    };
  }, [editorFocused]);

  const showMobileToolbar =
    editorFocused && keyboardMetrics.open && isTouchPhoneViewport();

  // Keep the editor's bottom padding above the keyboard + toolbar so the cursor line is never covered
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (showMobileToolbar) {
      const pad = keyboardMetrics.bottomOffset + TOOLBAR_HEIGHT_PX + 16;
      view.scrollDOM.style.paddingBottom = `${pad}px`;
      view.dispatch({
        effects: EditorView.scrollIntoView(view.state.selection.main.head),
        annotations: externalSync.of(true),
      });
    } else {
      view.scrollDOM.style.paddingBottom = "";
    }
  }, [showMobileToolbar, keyboardMetrics.bottomOffset]);

  // Update list indent unit live when settings change without resetting editor state
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: listEditingCompartmentRef.current.reconfigure(
        listEditingExtension("\t", listIndent),
      ),
    });
  }, [listIndent]);

  // Keep page link existing/missing styling in sync whenever the page tree changes
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setPageLinksTree.of(tree),
      annotations: externalSync.of(true),
    });
  }, [tree]);

  // Keep inline image previews and attachment chips resolved against the latest page path (e.g. after rename/move)
  const lastImagesPagePathRef = useRef<string>(pagePath);
  useEffect(() => {
    if (lastImagesPagePathRef.current === pagePath) return;
    lastImagesPagePathRef.current = pagePath;
    const view = viewRef.current;
    if (!view) return;
    imageCacheRef.current.clear();
    view.dispatch({
      effects: [
        setImagesPagePath.of(pagePath),
        setAttachmentsPagePath.of(pagePath),
      ],
      annotations: externalSync.of(true),
    });
  }, [pagePath]);

  // Update search match decorations / jump when matchHighlight changes on the already-open page
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    applyMatchHighlight(view, matchHighlight, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchHighlight]);

  return (
    <>
      <div
        className={`editor-host${isDragOver ? " is-drag-over" : ""}`}
        ref={hostRef}
        onDragEnter={(e) => {
          if (!e.dataTransfer?.types.includes("Files")) return;
          e.preventDefault();
          dragDepthRef.current += 1;
          setIsDragOver(true);
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer?.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={(e) => {
          if (!e.dataTransfer?.types.includes("Files")) return;
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            setIsDragOver(false);
          }
        }}
        onDrop={(e) => {
          dragDepthRef.current = 0;
          setIsDragOver(false);
          const files = e.dataTransfer?.files;
          if (!files || files.length === 0) return;
          e.preventDefault();
          e.stopPropagation();
          const view = viewRef.current;
          const dropPos = view
            ? (view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined)
            : undefined;
          void insertBrowserFiles(Array.from(files), dropPos);
        }}
      />
      {lightbox && (
        <ImageLightbox image={lightbox} onClose={() => setLightbox(null)} />
      )}
      {toggleMenu && (
        <ToggleMenu
          narrow={narrow}
          anchor={toggleMenu.anchor}
          defaultOpen={toggleMenu.defaultOpen}
          onSetDefault={(open) => {
            const view = viewRef.current;
            if (view) {
              runSetToggleDefault(view, toggleMenu.summaryLine, open);
            }
            setToggleMenu(null);
          }}
          onRemove={() => {
            const view = viewRef.current;
            if (view) {
              runRemoveToggle(view, toggleMenu.summaryLine);
            }
            setToggleMenu(null);
          }}
          onClose={() => setToggleMenu(null)}
        />
      )}
      {tableMenu && (
        <TableMenu
          narrow={narrow}
          anchor={tableMenu.anchor}
          row={tableMenu.row}
          rowCount={tableMenu.rowCount}
          colCount={tableMenu.colCount}
          onAction={(action) => {
            const view = viewRef.current;
            if (view) {
              runTableMenuAction(
                view,
                tableMenu.tableFrom,
                action,
                tableMenu.row,
                tableMenu.col,
              );
            }
            setTableMenu(null);
          }}
          onClose={() => setTableMenu(null)}
        />
      )}
      {linkPopup && (
        <LinkPopup
          link={linkPopup.link}
          anchor={linkPopup.anchor}
          onOpen={() => {
            const href = linkPopup.link.href;
            setLinkPopup(null);
            void handleOpenExternalLink(href);
          }}
          onEdit={() => {
            const current = linkPopup;
            setLinkPopup(null);
            setLinkForm({
              existing: current.link,
              initialText: current.link.text,
              initialUrl: current.link.url,
              anchor: current.anchor,
            });
          }}
          onCopy={() => {
            const href = linkPopup.link.href;
            setLinkPopup(null);
            void copyText(href);
          }}
          onClose={() => setLinkPopup(null)}
        />
      )}
      {linkForm && (
        <LinkForm
          initialText={linkForm.initialText}
          initialUrl={linkForm.initialUrl}
          anchor={linkForm.anchor}
          onSubmit={(text, url) => {
            const view = viewRef.current;
            if (view) {
              runApplyLink(view, linkForm.existing, text, url);
              view.focus();
            }
            setLinkForm(null);
          }}
          onCancel={() => {
            setLinkForm(null);
            viewRef.current?.focus();
          }}
        />
      )}
      {pageLinkPopup && (
        <PageLinkPopup
          link={pageLinkPopup.link}
          resolvedPath={resolvePageTarget(tree, pageLinkPopup.link.target)}
          anchor={pageLinkPopup.anchor}
          onOpen={() => {
            const target = pageLinkPopup.link.target;
            setPageLinkPopup(null);
            onOpenPageLinkRef.current?.(target);
          }}
          onEdit={() => {
            const current = pageLinkPopup;
            setPageLinkPopup(null);
            setPageLinkForm({
              existing: current.link,
              anchor: current.anchor,
            });
          }}
          onRemove={() => {
            const view = viewRef.current;
            const current = pageLinkPopup;
            setPageLinkPopup(null);
            if (view) {
              runRemovePageLink(view, current.link);
              view.focus();
            }
          }}
          onClose={() => setPageLinkPopup(null)}
        />
      )}
      {pageLinkForm && (
        <PageLinkForm
          initialTarget={pageLinkForm.existing.target}
          initialLabel={pageLinkForm.existing.label ?? ""}
          tree={tree}
          recent={recentPages}
          currentPath={pagePath}
          anchor={pageLinkForm.anchor}
          onSubmit={(target, label) => {
            const view = viewRef.current;
            if (view) {
              runApplyPageLinkEdit(view, pageLinkForm.existing, target, label);
              view.focus();
            }
            setPageLinkForm(null);
          }}
          onCancel={() => {
            setPageLinkForm(null);
            viewRef.current?.focus();
          }}
        />
      )}
      {pageLinkPicker && (
        <PageLinkPicker
          items={pickerItems}
          highlightedIndex={Math.min(
            pickerHighlight,
            Math.max(0, pickerItems.length - 1),
          )}
          anchor={pageLinkPicker.anchor}
          onHighlight={setPickerHighlight}
          onPick={(path) => {
            const view = viewRef.current;
            const current = pageLinkPicker;
            dismissedTriggerKeyRef.current = null;
            setPageLinkPicker(null);
            if (view) {
              runApplyPageLinkPick(view, current.trigger, path);
              view.focus();
            }
          }}
          onClose={() => {
            dismissedTriggerKeyRef.current = `${pageLinkPicker.trigger.from}:${pageLinkPicker.trigger.query}`;
            setPageLinkPicker(null);
          }}
        />
      )}
      {slashMenu && !pageLinkPicker && (
        <SlashMenu
          items={slashItems}
          highlightedIndex={Math.min(
            slashHighlight,
            Math.max(0, slashItems.length - 1),
          )}
          anchor={slashMenu.anchor}
          onHighlight={setSlashHighlight}
          onPick={(commandId) => {
            const view = viewRef.current;
            const current = slashMenu;
            if (view) {
              handleSlashPick(view, current.trigger, commandId);
            } else {
              setSlashMenu(null);
            }
          }}
          onClose={() => {
            dismissedSlashKeyRef.current = `${slashMenu.trigger.from}:${slashMenu.trigger.query}`;
            setSlashMenu(null);
          }}
        />
      )}
      {selectionMenu &&
        !selectionDismissed &&
        !pageLinkPicker &&
        !slashMenu &&
        !linkForm &&
        !pageLinkForm &&
        !linkPopup &&
        !pageLinkPopup &&
        !toggleMenu &&
        !lightbox && (
          <SelectionMenu
            blockType={selectionMenu.blockType}
            multiLine={selectionMenu.multiLine}
            anchor={selectionMenu.anchor}
            onSetBlockType={handleSelectionBlockType}
            onWrapToggle={() => {
              const view = viewRef.current;
              if (view) {
                runWrapInToggle(view);
              }
              setSelectionMenu(null);
            }}
            onInline={handleSelectionInline}
            onClose={() => setSelectionDismissed(true)}
          />
        )}
      {linkNotice && (
        <div className="link-notice" role="status" aria-live="polite">
          {linkNotice}
        </div>
      )}
      {showMobileToolbar && (
        <EditorToolbar
          state={toolbarInfo}
          canUndo={toolbarInfo.canUndo}
          bottomOffset={keyboardMetrics.bottomOffset}
          onAction={handleToolbarAction}
        />
      )}
    </>
  );
});
