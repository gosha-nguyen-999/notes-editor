import { useCallback, useEffect, useRef, useState } from "react";
import { Autosaver } from "../core/autosave";
import {
  countSubPages,
  dropInside,
  isSameOrInside,
  pageErrorMessage,
  remapPath,
  remapPaths,
} from "../core/page-paths";
import { PageError, PageStore, type TreeNode } from "../core/pages";
import { expandTo, type NavKey, navigateTree } from "../core/tree-view";
import { notesFileSystem, onAppClosing } from "../platform";
import { ConfirmDialog } from "./ConfirmDialog";
import type { EditorHandle } from "./Editor";
import { NameDialog } from "./NameDialog";
import { type InlineNameEdit, PageTree } from "./PageTree";
import { PageView } from "./PageView";
import { RowMenu } from "./RowMenu";
import "./App.css";

const NARROW_MEDIA = "(max-width: 699px)";
const SAVE_ERROR_MESSAGE =
  "Couldn't save this page. Your text is kept and will be saved again.";

function pageTitleFromPath(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

function treeContains(nodes: TreeNode[], target: string): boolean {
  for (const node of nodes) {
    if (node.path === target) return true;
    if (node.children.length > 0 && treeContains(node.children, target)) {
      return true;
    }
  }
  return false;
}

interface MenuState {
  path: string;
  anchor: { x: number; y: number } | null;
}

interface DeleteTarget {
  path: string;
  name: string;
  subPageCount: number;
}

export default function App() {
  const storeRef = useRef<PageStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new PageStore(notesFileSystem());
  }

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [pageContent, setPageContent] = useState<string | null>(null);
  const [loadVersion, setLoadVersion] = useState(0);
  const [pageError, setPageError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia(NARROW_MEDIA).matches
      : false,
  );

  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const [nameEdit, setNameEdit] = useState<InlineNameEdit | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const editorRef = useRef<EditorHandle | null>(null);
  const openPathRef = useRef<string | null>(null);
  openPathRef.current = openPath;

  const narrowRef = useRef<boolean>(narrow);
  narrowRef.current = narrow;

  const treeRef = useRef<TreeNode[]>(tree);
  treeRef.current = tree;

  const nameEditRef = useRef<InlineNameEdit | null>(nameEdit);
  nameEditRef.current = nameEdit;

  const deleteTargetRef = useRef<DeleteTarget | null>(deleteTarget);
  deleteTargetRef.current = deleteTarget;

  const readSeqRef = useRef(0);

  const autosaverRef = useRef<Autosaver | null>(null);
  if (!autosaverRef.current) {
    autosaverRef.current = new Autosaver({
      save: async (path, text) => {
        await storeRef.current!.write(path, text);
        setSaveError(null);
      },
      onError: (path, err) => {
        console.error("Failed to save page:", path, err);
        setSaveError(SAVE_ERROR_MESSAGE);
      },
    });
  }

  // Sync narrow breakpoint with CSS (700px)
  useEffect(() => {
    const mq = window.matchMedia(NARROW_MEDIA);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    setNarrow(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const handleEditorChange = useCallback((path: string, text: string) => {
    autosaverRef.current!.change(path, text);
  }, []);

  const flushBeforeAction = useCallback(async (): Promise<boolean> => {
    await autosaverRef.current!.flush();
    if (autosaverRef.current!.hasPending()) {
      setSaveError(SAVE_ERROR_MESSAGE);
      return false;
    }
    return true;
  }, []);

  const openPage = useCallback((path: string) => {
    const seq = ++readSeqRef.current;
    const wasClosed = openPathRef.current === null;

    setSelectedPath(path);
    setExpanded((prev) => expandTo(path, prev));

    (async () => {
      await autosaverRef.current!.flush();
      if (readSeqRef.current !== seq) return;

      try {
        const text = await storeRef.current!.read(path);
        if (readSeqRef.current !== seq) return;

        if (narrowRef.current && wasClosed) {
          window.history.pushState({ pageOpen: true, path }, "");
        }

        setOpenPath(path);
        setPageError(null);
        setPageContent(text);
        setLoadVersion((v) => v + 1);
      } catch (err: unknown) {
        if (readSeqRef.current !== seq) return;
        if (err instanceof PageError && err.code === "not-found") {
          setOpenPath(null);
          setPageContent(null);
          setPageError(null);
          return;
        }
        console.error("Failed to open page:", err);
        if (narrowRef.current && wasClosed) {
          window.history.pushState({ pageOpen: true, path }, "");
        }
        setOpenPath(path);
        setPageContent(null);
        setPageError("Couldn't open this page.");
      }
    })();
  }, []);

  const startCreate = useCallback((parent: string) => {
    setMenuState(null);
    setNameError(null);
    if (parent !== "") {
      setExpanded((prev) => {
        const next = expandTo(parent, prev);
        next.add(parent);
        return next;
      });
    }
    setNameEdit({ mode: "create", parent });
  }, []);

  const startRename = useCallback((path: string) => {
    setMenuState(null);
    setNameError(null);
    setExpanded((prev) => expandTo(path, prev));
    setNameEdit({
      mode: "rename",
      path,
      currentName: pageTitleFromPath(path),
    });
  }, []);

  const startDelete = useCallback((path: string) => {
    setMenuState(null);
    setNameEdit(null);
    setNameError(null);
    setDeleteError(null);
    setDeleteTarget({
      path,
      name: pageTitleFromPath(path),
      subPageCount: countSubPages(treeRef.current, path),
    });
  }, []);

  const handleSubmitNameEdit = useCallback(
    async (rawValue: string) => {
      const edit = nameEditRef.current;
      if (!edit) return;

      setNameBusy(true);
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          setNameEdit(null);
          setNameError(null);
          return;
        }

        const store = storeRef.current!;
        if (edit.mode === "create") {
          const newPath = await store.createPage(edit.parent, rawValue);
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          setExpanded((prev) => {
            const next = expandTo(newPath, prev);
            if (edit.parent !== "") {
              next.add(edit.parent);
            }
            return next;
          });
          setNameEdit(null);
          setNameError(null);
          openPage(newPath);
        } else {
          const newPath = await store.rename(edit.path, rawValue);
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          setExpanded((prev) => remapPaths(prev, edit.path, newPath));
          setSelectedPath((prev) =>
            prev === null ? null : remapPath(prev, edit.path, newPath),
          );
          setOpenPath((prev) =>
            prev === null ? null : remapPath(prev, edit.path, newPath),
          );
          setNameEdit(null);
          setNameError(null);
        }
      } catch (err: unknown) {
        setNameError(pageErrorMessage(err));
      } finally {
        setNameBusy(false);
      }
    },
    [flushBeforeAction, openPage],
  );

  const handleCancelNameEdit = useCallback(() => {
    setNameEdit(null);
    setNameError(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    const target = deleteTargetRef.current;
    if (!target) return;

    setDeleteBusy(true);
    try {
      const flushed = await flushBeforeAction();
      if (!flushed) {
        setDeleteTarget(null);
        setDeleteError(null);
        return;
      }

      const store = storeRef.current!;
      await store.deletePage(target.path);
      const nextTree = await store.listTree();
      setTree(nextTree);
      setTreeError(null);
      setExpanded((prev) => dropInside(prev, target.path));
      setSelectedPath((prev) =>
        prev !== null && isSameOrInside(prev, target.path) ? null : prev,
      );

      if (
        openPathRef.current !== null &&
        isSameOrInside(openPathRef.current, target.path)
      ) {
        readSeqRef.current++;
        setOpenPath(null);
        setPageContent(null);
        setPageError(null);
        if (narrowRef.current && window.history.state?.pageOpen) {
          window.history.back();
        }
      }

      setDeleteTarget(null);
      setDeleteError(null);
    } catch (err: unknown) {
      setDeleteError(pageErrorMessage(err));
      if (err instanceof PageError && err.code === "not-found") {
        try {
          const nextTree = await storeRef.current!.listTree();
          setTree(nextTree);
          setTreeError(null);
        } catch {
          // Keep showing the delete error
        }
      }
    } finally {
      setDeleteBusy(false);
    }
  }, [flushBeforeAction]);

  const handleCancelDelete = useCallback(() => {
    setDeleteTarget(null);
    setDeleteError(null);
  }, []);

  const handleBack = useCallback(() => {
    void autosaverRef.current!.flush();
    if (window.history.state?.pageOpen) {
      window.history.back();
    } else {
      readSeqRef.current++;
      setOpenPath(null);
      setPageContent(null);
      setPageError(null);
    }
  }, []);

  // Global shortcuts: Alt+N (new top-level page), Alt+Shift+N (new sub-page of open page)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (deleteTargetRef.current !== null) return;
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.key.toLowerCase() === "n" || e.code === "KeyN")
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          startCreate(openPathRef.current ?? "");
        } else {
          startCreate("");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [startCreate]);

  // Android back gesture / browser history back returns to tree on narrow layout
  useEffect(() => {
    const onPopState = () => {
      if (openPathRef.current !== null) {
        void autosaverRef.current!.flush();
        readSeqRef.current++;
        setOpenPath(null);
        setPageContent(null);
        setPageError(null);
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Flush on window blur, page hidden (Android app switch), and desktop window close
  useEffect(() => {
    const onBlur = () => {
      void autosaverRef.current!.flush();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void autosaverRef.current!.flush();
      }
    };

    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);

    let disposed = false;
    let unlistenClose: (() => void) | null = null;
    void onAppClosing(async () => {
      await autosaverRef.current!.flush();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenClose = fn;
      }
    });

    return () => {
      disposed = true;
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlistenClose?.();
    };
  }, []);

  // Initial load: fixMissingPages(), then listTree()
  useEffect(() => {
    let cancelled = false;
    const store = storeRef.current!;

    (async () => {
      try {
        await store.fixMissingPages();
        const nextTree = await store.listTree();
        if (cancelled) return;
        setTree(nextTree);
        setTreeError(null);
      } catch (err: unknown) {
        console.error("Failed to load pages:", err);
        if (!cancelled) {
          setTreeError("Couldn't load the pages.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Reload tree and (if no unsaved changes) reload open page when the window regains focus
  useEffect(() => {
    const onFocus = () => {
      const store = storeRef.current!;
      (async () => {
        try {
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);

          const currentOpen = openPathRef.current;
          if (currentOpen === null) return;

          // Keep the editor untouched while the open page has unsaved text
          if (autosaverRef.current!.hasPending(currentOpen)) {
            return;
          }

          if (!treeContains(nextTree, currentOpen)) {
            readSeqRef.current++;
            setOpenPath(null);
            setPageContent(null);
            setPageError(null);
            return;
          }

          const seq = ++readSeqRef.current;
          try {
            const diskText = await store.read(currentOpen);
            if (readSeqRef.current !== seq) return;
            if (autosaverRef.current!.hasPending(currentOpen)) return;

            const currentEditorText = editorRef.current?.getText();
            if (currentEditorText !== null && currentEditorText !== undefined) {
              if (diskText !== currentEditorText) {
                editorRef.current?.replaceExternalText(diskText);
              }
            } else {
              setPageContent(diskText);
              setLoadVersion((v) => v + 1);
            }
          } catch (err: unknown) {
            if (readSeqRef.current !== seq) return;
            if (err instanceof PageError && err.code === "not-found") {
              setOpenPath(null);
              setPageContent(null);
              setPageError(null);
              return;
            }
            console.error("Failed to reload open page on focus:", err);
            setPageError("Couldn't open this page.");
          }
        } catch (err: unknown) {
          console.error("Failed to reload pages on focus:", err);
          setTreeError("Couldn't load the pages.");
        }
      })();
    };

    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const handleToggleExpand = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const handleNavigate = useCallback(
    (key: NavKey) => {
      const result = navigateTree(tree, expanded, selectedPath, key);
      setSelectedPath(result.selected);
      setExpanded(result.expanded);
    },
    [tree, expanded, selectedPath],
  );

  const handleOpenRowMenu = useCallback(
    (path: string, anchor: { x: number; y: number } | null) => {
      setNameEdit(null);
      setNameError(null);
      setMenuState({ path, anchor });
    },
    [],
  );

  const handleOpenPageMenu = useCallback((path: string) => {
    setNameEdit(null);
    setNameError(null);
    setMenuState({ path, anchor: null });
  }, []);

  const showTree = !narrow || openPath === null;
  const showPage = !narrow || openPath !== null;

  const nameDialogTitle =
    nameEdit?.mode === "rename"
      ? "Rename page"
      : nameEdit?.mode === "create" && nameEdit.parent !== ""
        ? "New sub-page"
        : "New page";

  return (
    <div className="app-layout">
      {showTree && (
        <PageTree
          tree={tree}
          expanded={expanded}
          openPath={openPath}
          selectedPath={selectedPath}
          narrow={narrow}
          error={treeError}
          inlineEdit={nameEdit}
          inlineError={nameError}
          menuTargetPath={menuState?.path ?? null}
          onToggleExpand={handleToggleExpand}
          onOpenPage={openPage}
          onSelectPath={setSelectedPath}
          onNavigate={handleNavigate}
          onNewTopLevel={() => startCreate("")}
          onOpenRowMenu={handleOpenRowMenu}
          onStartRename={startRename}
          onStartDelete={startDelete}
          onSubmitInlineEdit={handleSubmitNameEdit}
          onCancelInlineEdit={handleCancelNameEdit}
          onClearInlineError={() => setNameError(null)}
        />
      )}
      {showPage && (
        <PageView
          openPath={openPath}
          content={pageContent}
          loadVersion={loadVersion}
          error={pageError}
          saveError={saveError}
          narrow={narrow}
          editorRef={editorRef}
          onChange={handleEditorChange}
          onOpenPage={openPage}
          onBack={handleBack}
          onOpenPageMenu={handleOpenPageMenu}
        />
      )}
      {menuState && (
        <RowMenu
          narrow={narrow}
          anchor={menuState.anchor}
          onNewSubPage={() => startCreate(menuState.path)}
          onRename={() => startRename(menuState.path)}
          onDelete={() => startDelete(menuState.path)}
          onClose={() => setMenuState(null)}
        />
      )}
      {narrow && nameEdit && (
        <NameDialog
          title={nameDialogTitle}
          initialValue={
            nameEdit.mode === "rename" ? nameEdit.currentName : ""
          }
          selectAll={nameEdit.mode === "rename"}
          error={nameError}
          busy={nameBusy}
          onClearError={() => setNameError(null)}
          onSubmit={handleSubmitNameEdit}
          onCancel={handleCancelNameEdit}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          pageName={deleteTarget.name}
          subPageCount={deleteTarget.subPageCount}
          error={deleteError}
          busy={deleteBusy}
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
        />
      )}
    </div>
  );
}
