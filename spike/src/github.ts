const REPO_STORAGE_KEY = "stage0_github_repo";

export function getSavedRepo(): string | null {
  const val = localStorage.getItem(REPO_STORAGE_KEY);
  return val && val.trim().length > 0 ? val.trim() : null;
}

export function saveRepo(repo: string): void {
  localStorage.setItem(REPO_STORAGE_KEY, repo.trim());
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

function formatTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function extractErrorMessage(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { message?: string };
    if (json?.message) {
      return `${res.status} ${json.message}`;
    }
  } catch {
    // fall through
  }
  return `${res.status} ${res.statusText || "Request failed"}`;
}

export interface GitHubTestResult {
  ok: boolean;
  summary: string;
}

export async function runGitHubReadAndWrite(
  repo: string,
  token: string,
): Promise<GitHubTestResult> {
  const readUrl = `https://api.github.com/repos/${repo}/contents/README.md`;
  const readRes = await fetch(readUrl, {
    method: "GET",
    headers: githubHeaders(token),
  });

  if (!readRes.ok) {
    return {
      ok: false,
      summary: `GET README.md -> ${await extractErrorMessage(readRes)}`,
    };
  }

  const ts = formatTimestamp();
  const path = `stage0/test-${ts}.md`;
  const writeRes = await putGitHubFile(
    repo,
    token,
    path,
    `# Stage 0 test\n\nWritten at ${new Date().toISOString()}\n`,
    `Stage 0 test write (${ts})`,
    false,
  );

  if (!writeRes.ok) {
    return {
      ok: false,
      summary: `GET README.md ${readRes.status}, PUT ${path} -> ${writeRes.summary}`,
    };
  }

  return {
    ok: true,
    summary: `GET README.md ${readRes.status}, PUT ${path} ${writeRes.summary}`,
  };
}

export async function writeLeaveFile(
  repo: string,
  token: string,
): Promise<GitHubTestResult> {
  const ts = formatTimestamp();
  const path = `stage0/leave-${ts}.md`;
  const res = await putGitHubFile(
    repo,
    token,
    path,
    `# Stage 0 leave check\n\nTriggered on visibilitychange (hidden) at ${new Date().toISOString()}\n`,
    `Stage 0 leave write (${ts})`,
    true,
  );

  return {
    ok: res.ok,
    summary: `PUT ${path} ${res.summary}`,
  };
}

async function putGitHubFile(
  repo: string,
  token: string,
  path: string,
  content: string,
  message: string,
  keepalive: boolean,
): Promise<GitHubTestResult> {
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const body = JSON.stringify({
    message,
    content: encodeUtf8Base64(content),
  });

  const res = await fetch(url, {
    method: "PUT",
    headers: githubHeaders(token),
    body,
    keepalive,
  });

  if (!res.ok) {
    return {
      ok: false,
      summary: await extractErrorMessage(res),
    };
  }

  return {
    ok: true,
    summary: `${res.status}`,
  };
}
