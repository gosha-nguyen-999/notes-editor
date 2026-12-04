import { useCallback, useEffect, useRef, useState } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  redo,
  undo,
} from "@codemirror/commands";
import {
  defaultHighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import {
  BaseDirectory,
  mkdir,
  readDir,
  readTextFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  Importance,
  Schedule,
  Visibility,
  createChannel,
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { generateSampleChecklist } from "./sampleText";
import {
  loadSecureToken,
  maskTokenTail,
  saveSecureToken,
} from "./secureToken";
import {
  getSavedRepo,
  runGitHubReadAndWrite,
  saveRepo,
  writeLeaveFile,
} from "./github";
import "./App.css";

const MAX_LOGS = 5;
const ANDROID_CHANNEL_ID = "stage0-reminders";

function isAndroid(): boolean {
  return /android/i.test(navigator.userAgent);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export default function App() {
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const tokenRef = useRef<string | null>(null);

  const [logs, setLogs] = useState<string[]>([]);
  const [viewportStyle, setViewportStyle] = useState<{
    top: number;
    height: number;
  }>(() => ({
    top: window.visualViewport?.offsetTop ?? 0,
    height: window.visualViewport?.height ?? window.innerHeight,
  }));

  // Modals for Token (password input) and GitHub repo (owner/repo)
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [showRepoModal, setShowRepoModal] = useState(false);
  const [repoInput, setRepoInput] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const appendLog = useCallback((line: string) => {
    setLogs((prev) => [...prev, line].slice(-MAX_LOGS));
  }, []);

  // Keep the app shell sized to window.visualViewport so the bottom toolbar
  // sits directly above the on-screen keyboard on Android.
  useEffect(() => {
    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportStyle({
          top: Math.max(0, Math.round(vv.offsetTop)),
          height: Math.round(vv.height),
        });
      } else {
        setViewportStyle({ top: 0, height: window.innerHeight });
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);

    return () => {
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, []);

  // Mount CodeMirror 6 editor
  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: generateSampleChecklist(),
      extensions: [
        EditorState.tabSize.of(2),
        indentUnit.of("  "),
        history(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          spellcheck: "true",
          autocapitalize: "sentences",
        }),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
      ],
    });

    const view = new EditorView({
      state,
      parent: host,
    });
    editorViewRef.current = view;

    return () => {
      view.destroy();
      editorViewRef.current = null;
    };
  }, []);

  // Preload saved token into memory so visibilitychange can start a GitHub write immediately
  useEffect(() => {
    loadSecureToken()
      .then((saved) => {
        if (saved) {
          tokenRef.current = saved;
        }
      })
      .catch(() => {
        // Ignore on startup; Token button will surface any storage error
      });
  }, []);

  // Check 9: trigger a small GitHub write immediately when leaving the app
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== "hidden") return;
      const repo = getSavedRepo();
      const token = tokenRef.current;
      if (!repo || !token) return;

      writeLeaveFile(repo, token)
        .then((res) => {
          appendLog(
            res.ok
              ? `PASS Leave: ${res.summary}`
              : `FAIL Leave: ${res.summary}`,
          );
        })
        .catch((err) => {
          appendLog(`FAIL Leave: ${errorMessage(err)}`);
        });
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [appendLog]);

  // --- Top bar actions ---

  const handleFiles = async () => {
    setBusyAction("Files");
    try {
      const folder = "Test";
      const filePath = "Test/Sample note.md";
      const expected = `# Sample note\n\n- [ ] Mua rau muống và cà chua\n- [x] Stage 0 files check\n`;

      await mkdir(folder, { baseDir: BaseDirectory.AppData, recursive: true });
      await writeTextFile(filePath, expected, {
        baseDir: BaseDirectory.AppData,
      });
      const actual = await readTextFile(filePath, {
        baseDir: BaseDirectory.AppData,
      });

      if (actual !== expected) {
        appendLog("FAIL Files: read-back content did not match");
        return;
      }

      const entries = await readDir(folder, {
        baseDir: BaseDirectory.AppData,
      });
      const count = entries.length;
      appendLog(
        `PASS Files: wrote, read back and listed ${count} ${count === 1 ? "note" : "notes"}`,
      );
    } catch (err) {
      appendLog(`FAIL Files: ${errorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToken = async () => {
    setBusyAction("Token");
    try {
      const existing = await loadSecureToken();
      if (existing && existing.length > 0) {
        tokenRef.current = existing;
        appendLog(`PASS Token: found (ends ${maskTokenTail(existing)})`);
      } else {
        setTokenInput("");
        setShowTokenModal(true);
      }
    } catch (err) {
      appendLog(`FAIL Token: ${errorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      appendLog("FAIL Token: token cannot be empty");
      return;
    }

    setBusyAction("Token");
    setShowTokenModal(false);
    setTokenInput("");

    try {
      await saveSecureToken(trimmed);
      tokenRef.current = trimmed;
      appendLog(`PASS Token: saved securely (ends ${maskTokenTail(trimmed)})`);
    } catch (err) {
      appendLog(`FAIL Token: ${errorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const executeGitHubCheck = async (repo: string) => {
    setBusyAction("GitHub");
    try {
      let token = tokenRef.current;
      if (!token) {
        token = await loadSecureToken();
        if (token) tokenRef.current = token;
      }

      if (!token) {
        appendLog("FAIL GitHub: no token saved (press Token first)");
        return;
      }

      const res = await runGitHubReadAndWrite(repo, token);
      appendLog(
        res.ok ? `PASS GitHub: ${res.summary}` : `FAIL GitHub: ${res.summary}`,
      );
    } catch (err) {
      appendLog(`FAIL GitHub: ${errorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGitHub = async () => {
    const saved = getSavedRepo();
    if (!saved) {
      setRepoInput("");
      setShowRepoModal(true);
      return;
    }
    await executeGitHubCheck(saved);
  };

  const handleRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoInput.trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(trimmed)) {
      appendLog("FAIL GitHub: repo must be in owner/repo format");
      return;
    }

    saveRepo(trimmed);
    setShowRepoModal(false);
    setRepoInput("");
    await executeGitHubCheck(trimmed);
  };

  const handleNotify = async () => {
    setBusyAction("Notify");
    try {
      let granted = await isPermissionGranted();
      if (!granted) {
        const perm = await requestPermission();
        granted = perm === "granted";
      }

      if (!granted) {
        appendLog("FAIL Notify: permission denied");
        return;
      }

      const body = "Stage 0: 2 changes not synced, tap to sync";

      if (isAndroid()) {
        await createChannel({
          id: ANDROID_CHANNEL_ID,
          name: "Stage 0 Reminders",
          importance: Importance.High,
          visibility: Visibility.Public,
        });
        const fireAt = new Date(Date.now() + 10_000);
        sendNotification({
          title: "Stage 0",
          body,
          channelId: ANDROID_CHANNEL_ID,
          schedule: Schedule.at(fireAt, false, true),
          autoCancel: true,
        });
        appendLog("PASS Notify: scheduled for 10 seconds from now");
      } else {
        sendNotification({
          title: "Stage 0",
          body,
        });
        appendLog("PASS Notify: notification shown");
      }
    } catch (err) {
      appendLog(`FAIL Notify: ${errorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetText = () => {
    const view = editorViewRef.current;
    if (!view) return;
    const text = generateSampleChecklist();
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: 0 },
    });
    view.scrollDOM.scrollTop = 0;
    appendLog("PASS Reset text: restored 500-line sample");
  };

  // --- Keyboard toolbar actions (must not dismiss soft keyboard) ---

  const runToolbarAction = (action: (view: EditorView) => void) => {
    return (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      const view = editorViewRef.current;
      if (!view) return;
      action(view);
      if (!view.hasFocus) {
        view.focus();
      }
    };
  };

  const preventFocusSteal = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  };

  return (
    <div
      className="app-shell"
      style={{ top: `${viewportStyle.top}px`, height: `${viewportStyle.height}px` }}
    >
      <header className="top-bar">
        <button
          type="button"
          onClick={handleFiles}
          disabled={busyAction !== null}
        >
          Files
        </button>
        <button
          type="button"
          onClick={handleToken}
          disabled={busyAction !== null}
        >
          Token
        </button>
        <button
          type="button"
          onClick={handleGitHub}
          disabled={busyAction !== null}
        >
          GitHub
        </button>
        <button
          type="button"
          onClick={handleNotify}
          disabled={busyAction !== null}
        >
          Notify
        </button>
        <button
          type="button"
          onClick={handleResetText}
          disabled={busyAction !== null}
        >
          Reset text
        </button>
      </header>

      <section className="log-panel" aria-live="polite">
        {logs.length === 0 ? (
          <div className="log-line log-empty">
            Log: ready (last 5 results appear here)
          </div>
        ) : (
          logs.map((entry, idx) => (
            <div
              key={`${idx}-${entry}`}
              className={`log-line ${entry.startsWith("FAIL") ? "log-fail" : ""}`}
            >
              {entry}
            </div>
          ))
        )}
      </section>

      <main className="editor-pane" ref={editorHostRef} />

      <footer className="keyboard-toolbar" role="toolbar" aria-label="Editor toolbar">
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusSteal}
          onPointerDown={runToolbarAction((view) => indentMore(view))}
        >
          Tab
        </button>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusSteal}
          onPointerDown={runToolbarAction((view) => indentLess(view))}
        >
          Shift+Tab
        </button>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusSteal}
          onPointerDown={runToolbarAction((view) => {
            view.dispatch(view.state.replaceSelection("- [ ] "));
          })}
        >
          [ ]
        </button>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusSteal}
          onPointerDown={runToolbarAction((view) => undo(view))}
        >
          Undo
        </button>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusSteal}
          onPointerDown={runToolbarAction((view) => redo(view))}
        >
          Redo
        </button>
      </footer>

      {showTokenModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Save GitHub token">
          <form className="modal-card" onSubmit={handleTokenSubmit}>
            <label htmlFor="stage0-token-input">
              Test repo GitHub token (stored in OS secure storage):
            </label>
            <input
              id="stage0-token-input"
              type="password"
              autoFocus
              autoComplete="off"
              placeholder="github_pat_..."
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  setShowTokenModal(false);
                  setTokenInput("");
                }}
              >
                Cancel
              </button>
              <button type="submit">Save token</button>
            </div>
          </form>
        </div>
      )}

      {showRepoModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Set test GitHub repo">
          <form className="modal-card" onSubmit={handleRepoSubmit}>
            <label htmlFor="stage0-repo-input">
              Throwaway test repo (owner/repo):
            </label>
            <input
              id="stage0-repo-input"
              type="text"
              autoFocus
              autoComplete="off"
              placeholder="username/stage0-test-repo"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
            />
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  setShowRepoModal(false);
                  setRepoInput("");
                }}
              >
                Cancel
              </button>
              <button type="submit">Save &amp; Test</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
