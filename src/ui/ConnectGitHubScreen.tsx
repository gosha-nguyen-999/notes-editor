import { useEffect, useState } from "react";
import {
  accountKey,
  isValidBranch,
  parseRepoInput,
  TEMPLATE_REPO_URL,
  tokenCreationUrl,
  tokenKind,
  type Account,
  type RepoRef,
} from "../core/account";
import { checkGitHubRepoAccess, openExternal, saveToken } from "../platform";

const CLASSIC_TOKEN_MESSAGE =
  "This is a classic token, which can reach all your repos. Please make a fine-grained one.";

export interface ConnectGitHubScreenProps {
  mode: "connect" | "update-token";
  defaultDeviceNameValue: string;
  initialAccount?: {
    owner: string;
    repo: string;
    branch: string;
    deviceName: string;
  } | null;
  backLabel?: string;
  onConnected: (account: Extract<Account, { mode: "github" }>) => Promise<void> | void;
  onBack: () => void;
}

export function ConnectGitHubScreen({
  mode,
  defaultDeviceNameValue,
  initialAccount = null,
  backLabel = "Back",
  onConnected,
  onBack,
}: ConnectGitHubScreenProps) {
  const isUpdateOnly = mode === "update-token" && initialAccount !== null;

  const [repoInput, setRepoInput] = useState(
    initialAccount ? `${initialAccount.owner}/${initialAccount.repo}` : "",
  );
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [branch, setBranch] = useState(initialAccount?.branch ?? "main");
  const [branchCustomized, setBranchCustomized] = useState(false);
  const [editingBranch, setEditingBranch] = useState(false);
  const [deviceName, setDeviceName] = useState(
    initialAccount?.deviceName ?? defaultDeviceNameValue,
  );
  const [deviceNameEdited, setDeviceNameEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialAccount && !deviceNameEdited && defaultDeviceNameValue) {
      setDeviceName(defaultDeviceNameValue);
    }
  }, [defaultDeviceNameValue, deviceNameEdited, initialAccount]);

  const parsedRepo: RepoRef | null = isUpdateOnly
    ? { owner: initialAccount.owner, repo: initialAccount.repo }
    : parseRepoInput(repoInput);

  const trimmedToken = token.trim();
  const kind = trimmedToken ? tokenKind(trimmedToken) : null;
  const classicError = kind === "classic" ? CLASSIC_TOKEN_MESSAGE : null;
  const branchValid = isValidBranch(branch.trim());
  const cleanDevice = deviceName.trim();

  const handleOpenTemplate = () => {
    void openExternal(TEMPLATE_REPO_URL).catch(() => {});
  };

  const handleOpenTokenPage = () => {
    if (!parsedRepo) return;
    const url = tokenCreationUrl(
      parsedRepo,
      cleanDevice || defaultDeviceNameValue,
    );
    void openExternal(url).catch(() => {});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (!parsedRepo) {
      setError("Enter a GitHub repository as owner/repo or paste its link.");
      return;
    }

    if (!trimmedToken) {
      setError("Paste a fine-grained GitHub token.");
      return;
    }

    const currentKind = tokenKind(trimmedToken);
    if (currentKind === "classic") {
      setError(CLASSIC_TOKEN_MESSAGE);
      return;
    }
    if (currentKind === "invalid") {
      setError(
        "That doesn't look like a fine-grained GitHub token (it starts with github_pat_).",
      );
      return;
    }

    const targetBranch = branch.trim();
    if (!isValidBranch(targetBranch)) {
      setError("Enter a valid git branch name.");
      return;
    }

    const finalDevice = cleanDevice || defaultDeviceNameValue;
    if (!finalDevice) {
      setError("Enter a device name.");
      return;
    }

    setBusy(true);
    try {
      const result = await checkGitHubRepoAccess(parsedRepo, trimmedToken);
      if (!result.ok) {
        setError(result.message);
        return;
      }

      const key = accountKey(parsedRepo.owner, parsedRepo.repo);
      await saveToken(key, trimmedToken);

      const resolvedBranch = isUpdateOnly
        ? initialAccount.branch
        : branchCustomized
          ? targetBranch
          : result.defaultBranch;

      await onConnected({
        version: 1,
        mode: "github",
        deviceName: finalDevice.slice(0, 40),
        owner: parsedRepo.owner,
        repo: parsedRepo.repo,
        branch: resolvedBranch,
      });
    } catch (err: unknown) {
      setError(
        typeof err === "string" && err.trim()
          ? err
          : err instanceof Error && err.message
            ? err.message
            : "Couldn't save your GitHub token.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="setup-screen">
      <form className="setup-column connect-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="setup-header">
          <h1 className="setup-title">
            {isUpdateOnly ? "Update GitHub token" : "Connect GitHub"}
          </h1>
          {isUpdateOnly ? (
            <p className="setup-subtitle">
              {initialAccount.owner}/{initialAccount.repo} · {initialAccount.branch}
            </p>
          ) : (
            <p className="setup-subtitle">
              Use a fine-grained token limited to your notes repository.
            </p>
          )}
        </div>

        {!isUpdateOnly && (
          <>
            <section className="connect-step">
              <div className="connect-step-heading">
                <span className="connect-step-num">1</span>
                <span>Your notes repo</span>
              </div>
              <input
                type="text"
                className={`connect-input${repoInput.trim() && !parsedRepo ? " has-error" : ""}`}
                placeholder="owner/repo or its GitHub link"
                value={repoInput}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  if (error) setError(null);
                }}
              />
              {repoInput.trim() !== "" && parsedRepo && (
                <div className="connect-field-ok">
                  {parsedRepo.owner}/{parsedRepo.repo}
                </div>
              )}
              {repoInput.trim() !== "" && !parsedRepo && (
                <div className="connect-field-err">
                  Enter owner/repo or a github.com repository URL.
                </div>
              )}
              <div className="connect-template-row">
                Don&apos;t have one?{" "}
                <button
                  type="button"
                  className="connect-link-btn"
                  onClick={handleOpenTemplate}
                >
                  Create it from the template
                </button>
              </div>
            </section>

            <section className="connect-step">
              <div className="connect-step-heading">
                <span className="connect-step-num">2</span>
                <span>Use an existing token, or create one</span>
              </div>
              <p className="connect-template-row">
                Already have a saved token for this repo? Skip straight to Step 3
                and paste it.
              </p>
              <button
                type="button"
                className="dialog-btn"
                disabled={!parsedRepo || busy}
                onClick={handleOpenTokenPage}
              >
                Create new token on GitHub
              </button>
              <ul className="connect-guide-list">
                <li>
                  Repository access: <em>Only select repositories</em> → your
                  notes repo.
                </li>
                <li>
                  Permissions: <em>Contents → Read and write</em>.
                </li>
                <li>
                  Generate, copy it, and save it in your password manager
                  (GitHub won&apos;t show it again).
                </li>
                <li>
                  Optional: create a separate token for shared or untrusted
                  devices so you can revoke it on its own.
                </li>
              </ul>
            </section>
          </>
        )}

        <section className="connect-step">
          <div className="connect-step-heading">
            {!isUpdateOnly && <span className="connect-step-num">3</span>}
            <span>Paste the token</span>
          </div>
          <div className="connect-token-wrap">
            <input
              type={showToken ? "text" : "password"}
              className={`connect-input connect-token-input${classicError ? " has-error" : ""}`}
              placeholder="github_pat_…"
              value={token}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setToken(e.target.value);
                if (error) setError(null);
              }}
            />
            <button
              type="button"
              className="connect-eye-btn"
              aria-label={showToken ? "Hide token" : "Show token"}
              title={showToken ? "Hide token" : "Show token"}
              onClick={() => setShowToken((v) => !v)}
            >
              {showToken ? (
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                  <path
                    d="M3 3l14 14M8.5 8.6A2.5 2.5 0 0011.4 11.5M5.2 6.5C3.4 7.7 2.2 9.4 2 10c.7 1.8 3.6 5.5 8 5.5 1.3 0 2.5-.3 3.5-.8M10 4.5c4.4 0 7.3 3.7 8 5.5-.3.8-1 2-2.2 3.1"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                  <path
                    d="M2 10c.7-1.8 3.6-5.5 8-5.5s7.3 3.7 8 5.5c-.7 1.8-3.6 5.5-8 5.5S2.7 11.8 2 10z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx="10"
                    cy="10"
                    r="2.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              )}
            </button>
          </div>
          {classicError && (
            <div className="connect-field-err" role="alert">
              {classicError}
            </div>
          )}

          {isUpdateOnly && (
            <div className="connect-template-row">
              Need a new token?{" "}
              <button
                type="button"
                className="connect-link-btn"
                disabled={busy}
                onClick={handleOpenTokenPage}
              >
                Create token on GitHub
              </button>
            </div>
          )}

          {!isUpdateOnly && (
            <div className="connect-branch-row">
              {!editingBranch ? (
                <>
                  <span>Branch: {branch.trim() || "main"}</span>
                  <span aria-hidden="true"> · </span>
                  <button
                    type="button"
                    className="connect-link-btn"
                    disabled={busy}
                    onClick={() => setEditingBranch(true)}
                  >
                    change
                  </button>
                </>
              ) : (
                <div className="connect-branch-edit">
                  <label className="connect-field-label" htmlFor="connect-branch-input">
                    Branch
                  </label>
                  <input
                    id="connect-branch-input"
                    type="text"
                    className={`connect-input${!branchValid ? " has-error" : ""}`}
                    value={branch}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setBranch(e.target.value);
                      setBranchCustomized(true);
                      if (error) setError(null);
                    }}
                  />
                  {!branchValid && (
                    <div className="connect-field-err">
                      Enter a valid git branch name.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {!isUpdateOnly && (
          <section className="connect-step connect-device-section">
            <label className="connect-field-label" htmlFor="connect-device-input">
              Device name
            </label>
            <input
              id="connect-device-input"
              type="text"
              className="connect-input"
              value={deviceName}
              maxLength={40}
              disabled={busy}
              onChange={(e) => {
                setDeviceNameEdited(true);
                setDeviceName(e.target.value);
                if (error) setError(null);
              }}
            />
          </section>
        )}

        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}

        <div className="connect-actions">
          <button
            type="button"
            className="dialog-btn"
            disabled={busy}
            onClick={onBack}
          >
            {backLabel}
          </button>
          <button
            type="submit"
            className="dialog-btn dialog-btn-primary"
            disabled={busy || Boolean(classicError)}
          >
            {busy
              ? "Checking…"
              : isUpdateOnly
                ? "Save token"
                : "Connect"}
          </button>
        </div>
      </form>
    </div>
  );
}
