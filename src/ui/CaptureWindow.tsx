import { useCallback, useEffect, useRef, useState } from "react";
import { appendCapture, captureLines, inboxPath } from "../core/capture";
import { parseSettings, SETTINGS_PATH } from "../core/settings";
import {
  getNotesRoot,
  hideCaptureWindow,
  notesFileSystem,
  notifyInboxCaptured,
  onCaptureOpen,
  openCaptureWindow,
  openMainWindow,
} from "../platform";
import "./App.css";

function errorMessage(err: unknown): string {
  if (typeof err === "string" && err.trim().length > 0) return err;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return "Couldn't save to Inbox.";
}

async function ensureParentPages(captureFolder: string): Promise<void> {
  const clean = captureFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!clean) return;
  const fs = notesFileSystem();
  const parts = clean.split("/").filter(Boolean);
  let prefix = "";
  for (const part of parts) {
    prefix = prefix ? `${prefix}/${part}` : part;
    const md = `${prefix}.md`;
    if ((await fs.exists(md)) !== "file") {
      await fs.writeText(md, "");
    }
  }
}

export function CaptureWindow() {
  const [text, setText] = useState("");
  const [hasRoot, setHasRoot] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const openedAtRef = useRef<number>(0);
  const triggeredAtRef = useRef<number>(0);
  const savingRef = useRef<boolean>(false);

  useEffect(() => {
    document.title = "Quick Capture";
    document.documentElement.classList.add("is-capture");
    return () => {
      document.documentElement.classList.remove("is-capture");
    };
  }, []);

  const refreshRootAndFocus = useCallback(async () => {
    try {
      const root = await getNotesRoot();
      const ready = root !== null;
      setHasRoot(ready);
      if (ready) {
        requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      }
    } catch {
      setHasRoot(false);
    }
  }, []);

  useEffect(() => {
    void refreshRootAndFocus();

    let disposed = false;
    let unlisten: (() => void) | null = null;

    void onCaptureOpen((triggeredMs) => {
      openedAtRef.current = performance.now();
      triggeredAtRef.current = triggeredMs;
      void refreshRootAndFocus();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    const onWindowFocus = () => {
      openedAtRef.current = performance.now();
      textareaRef.current?.focus();
    };

    const onWindowBlur = () => {
      if (savingRef.current) return;
      // Ignore transient focus flicker immediately after showing the window.
      if (performance.now() - openedAtRef.current < 150) return;
      void hideCaptureWindow();
    };

    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [refreshRootAndFocus]);

  const handleCancel = useCallback(() => {
    setText("");
    setError(null);
    void hideCaptureWindow();
  }, []);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    const draft = text;
    if (captureLines(draft) === null) {
      setText("");
      setError(null);
      await hideCaptureWindow();
      return;
    }

    savingRef.current = true;
    setError(null);
    setText("");
    await hideCaptureWindow();

    try {
      const fs = notesFileSystem();
      let rawSettings: string | null = null;
      try {
        if ((await fs.exists(SETTINGS_PATH)) === "file") {
          rawSettings = await fs.readText(SETTINGS_PATH);
        }
      } catch {
        rawSettings = null;
      }

      const { settings } = parseSettings(rawSettings);
      const relFile = inboxPath(settings.captureFolder);
      const pagePath = relFile.endsWith(".md") ? relFile.slice(0, -3) : relFile;

      await ensureParentPages(settings.captureFolder);

      let existing: string | null = null;
      if ((await fs.exists(relFile)) === "file") {
        existing = await fs.readText(relFile);
      }

      const nextText = appendCapture(existing, draft);
      if (nextText !== null) {
        await fs.writeText(relFile, nextText);
        if (triggeredAtRef.current > 0) {
          (
            window as unknown as { __lastCaptureElapsedMs?: number }
          ).__lastCaptureElapsedMs = Date.now() - triggeredAtRef.current;
        }
        await notifyInboxCaptured(pagePath);
      }
    } catch (err: unknown) {
      // Never lose a capture: show the box again with the draft and error line.
      setText(draft);
      setError(errorMessage(err));
      await openCaptureWindow();
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    } finally {
      savingRef.current = false;
    }
  }, [text]);

  useEffect(() => {
    if (hasRoot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void hideCaptureWindow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasRoot]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      handleCancel();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSave();
    }
  };

  if (!hasRoot) {
    return (
      <div className="capture-shell">
        <div className="capture-card capture-card-empty">
          <div className="capture-empty-msg">Choose a notes folder first</div>
          <div className="capture-empty-actions">
            <button
              type="button"
              className="dialog-btn dialog-btn-primary"
              onClick={() => {
                void hideCaptureWindow();
                void openMainWindow();
              }}
            >
              Open Notes Editor
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="capture-shell">
      <div className="capture-card">
        <textarea
          ref={textareaRef}
          className="capture-input"
          placeholder="Add to Inbox…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={handleKeyDown}
          rows={3}
          autoFocus
        />
        {error && (
          <div className="capture-error" role="alert">
            {error}
          </div>
        )}
        <div className="capture-hint">
          Enter to save · Shift+Enter new line · Esc cancel
        </div>
      </div>
    </div>
  );
}
