import { useEffect, useState } from "react";
import { APP_NAME } from "../core/app";
import { PageStore, type TreeNode } from "../core/pages";
import { notesFileSystem } from "../platform";
import "./App.css";

function countPages(nodes: TreeNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countPages(node.children);
  }
  return total;
}

export default function App() {
  const [status, setStatus] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    const store = new PageStore(notesFileSystem());

    store
      .listTree()
      .then((tree) => {
        if (cancelled) return;
        const count = countPages(tree);
        setStatus(`${count} ${count === 1 ? "page" : "pages"}`);
      })
      .catch((err: unknown) => {
        console.error("Failed to open notes folder:", err);
        if (!cancelled) {
          setStatus("Couldn't open the notes folder.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="app-center">
      <div>{APP_NAME}</div>
      {status && <div>{status}</div>}
    </main>
  );
}
