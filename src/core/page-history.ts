import { RemoteError } from "./sync-run";

export interface PageRevision {
  id: string;
  shortId: string;
  date: string;
  message: string;
  author: string;
}

export interface PageHistorySource {
  listRevisions(repoPath: string, limit?: number): Promise<PageRevision[]>;
  readRevision(repoPath: string, revisionId: string): Promise<string | null>;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asNonEmptyString(val: unknown): string {
  return typeof val === "string" && val.length > 0 ? val : "";
}

/** Parses GitHub's GET /repos/{owner}/{repo}/commits JSON array into PageRevision[] (newest first as returned).
 *  Skips non-object items or items missing a non-empty string `sha`.
 *  Uses `commit.committer?.date || commit.author?.date || ""`, first line of `commit.message`,
 *  and `commit.author?.name || author?.login || ""`. */
export function parseCommitList(raw: unknown): PageRevision[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const out: PageRevision[] = [];
  for (const item of raw) {
    const obj = asRecord(item);
    if (!obj) continue;

    const sha = asNonEmptyString(obj.sha);
    if (!sha) continue;

    const commit = asRecord(obj.commit);
    const committer = commit ? asRecord(commit.committer) : null;
    const commitAuthor = commit ? asRecord(commit.author) : null;
    const topAuthor = asRecord(obj.author);

    const date =
      asNonEmptyString(committer?.date) ||
      asNonEmptyString(commitAuthor?.date) ||
      "";

    const rawMessage = typeof commit?.message === "string" ? commit.message : "";
    const firstLine = rawMessage.split(/\r?\n/, 1)[0].trim();

    const author =
      asNonEmptyString(commitAuthor?.name) ||
      asNonEmptyString(topAuthor?.login) ||
      "";

    out.push({
      id: sha,
      shortId: sha.slice(0, 7),
      date,
      message: firstLine,
      author,
    });
  }

  return out;
}

/** User-facing error message for a failure while loading page history or a revision. Never leaks tokens. */
export function formatHistoryError(err: unknown): string {
  if (err instanceof RemoteError) {
    switch (err.kind) {
      case "offline":
        return "Couldn't reach GitHub. Check your internet connection.";
      case "auth":
        return "GitHub didn't accept the token. Update it in the account menu.";
      case "rate-limited":
        return "GitHub's API rate limit was reached. Wait a few minutes and try again.";
      default:
        return "Couldn't load page history.";
    }
  }
  return "Couldn't load page history.";
}
