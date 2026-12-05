import { useCallback, useEffect, useRef, useState } from "react";
import { PageError, PageStore, type TreeNode } from "../core/pages";
import { expandTo, type NavKey, navigateTree } from "../core/tree-view";
import { notesFileSystem } from "../platform";
import { PageTree } from "./PageTree";
import { PageView } from "./PageView";
import "./App.css";

const NARROW_MEDIA = "(max-width: 699px)";

function treeContains(nodes: TreeNode[], target: string): boolean {
  for (const node of nodes) {
    if (node.path === target) return true;
    if (node.children.length > 0 && treeContains(node.children, target)) {
      return true;
    }
  }
  return false;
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
  const [pageError, setPageError] = useState<string | null>(null);
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia(NARROW_MEDIA).matches
      : false,
  );

  const openPathRef = useRef<string | null>(null);
  openPathRef.current = openPath;

  const narrowRef = useRef<boolean>(narrow);
  narrowRef.current = narrow;

  const readSeqRef = useRef(0);

  // Sync narrow breakpoint with CSS (700px)
  useEffect(() => {
    const mq = window.matchMedia(NARROW_MEDIA);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    setNarrow(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const loadPageContent = useCallback(async (path: string) => {
    const seq = ++readSeqRef.current;
    setPageError(null);
    try {
      const text = await storeRef.current!.read(path);
      if (readSeqRef.current !== seq) return;
      setPageContent(text);
    } catch (err: unknown) {
      if (readSeqRef.current !== seq) return;
      if (err instanceof PageError && err.code === "not-found") {
        setOpenPath(null);
        setPageContent(null);
        setPageError(null);
        return;
      }
      console.error("Failed to open page:", err);
      setPageContent(null);
      setPageError("Couldn't open this page.");
    }
  }, []);

  const openPage = useCallback(
    (path: string) => {
      const wasClosed = openPathRef.current === null;
      setOpenPath(path);
      setSelectedPath(path);
      setExpanded((prev) => expandTo(path, prev));

      if (narrowRef.current && wasClosed) {
        window.history.pushState({ pageOpen: true, path }, "");
      }

      void loadPageContent(path);
    },
    [loadPageContent],
  );

  const handleBack = useCallback(() => {
    if (window.history.state?.pageOpen) {
      window.history.back();
    } else {
      readSeqRef.current++;
      setOpenPath(null);
      setPageContent(null);
      setPageError(null);
    }
  }, []);

  // Android back gesture / browser history back returns to tree on narrow layout
  useEffect(() => {
    const onPopState = () => {
      if (openPathRef.current !== null) {
        readSeqRef.current++;
        setOpenPath(null);
        setPageContent(null);
        setPageError(null);
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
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

  // Reload tree and open page when the window regains focus
  useEffect(() => {
    const onFocus = () => {
      const store = storeRef.current!;
      (async () => {
        try {
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);

          const currentOpen = openPathRef.current;
          if (currentOpen !== null) {
            if (!treeContains(nextTree, currentOpen)) {
              readSeqRef.current++;
              setOpenPath(null);
              setPageContent(null);
              setPageError(null);
            } else {
              await loadPageContent(currentOpen);
            }
          }
        } catch (err: unknown) {
          console.error("Failed to reload pages on focus:", err);
          setTreeError("Couldn't load the pages.");
        }
      })();
    };

    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadPageContent]);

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

  const showTree = !narrow || openPath === null;
  const showPage = !narrow || openPath !== null;

  return (
    <div className="app-layout">
      {showTree && (
        <PageTree
          tree={tree}
          expanded={expanded}
          openPath={openPath}
          selectedPath={selectedPath}
          error={treeError}
          onToggleExpand={handleToggleExpand}
          onOpenPage={openPage}
          onSelectPath={setSelectedPath}
          onNavigate={handleNavigate}
        />
      )}
      {showPage && (
        <PageView
          openPath={openPath}
          content={pageContent}
          error={pageError}
          narrow={narrow}
          onOpenPage={openPage}
          onBack={handleBack}
        />
      )}
    </div>
  );
}
