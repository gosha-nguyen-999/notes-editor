import { describe, expect, it } from "vitest";
import { encodeBase64Utf8, GitHubRemote } from "../src/core/github-remote";
import { formatHistoryError, parseCommitList } from "../src/core/page-history";
import { RemoteError } from "../src/core/sync-run";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("parseCommitList", () => {
  it("parses GitHub commit objects into PageRevision[] using first line of message and shortId", () => {
    const raw = [
      {
        sha: "a1b2c3d4e5f67890",
        commit: {
          message: "Sync from Desktop\n\nUpdated 2 pages",
          committer: { date: "2026-12-12T14:20:00Z" },
          author: { name: "Alice", date: "2026-12-12T14:19:00Z" },
        },
        author: { login: "alice-dev" },
      },
      {
        sha: "9f8e7d6c5b4a3210",
        commit: {
          message: "  Initial notes  ",
          author: { date: "2026-12-10T09:00:00Z" },
        },
        author: { login: "bob" },
      },
    ];

    expect(parseCommitList(raw)).toEqual([
      {
        id: "a1b2c3d4e5f67890",
        shortId: "a1b2c3d",
        date: "2026-12-12T14:20:00Z",
        message: "Sync from Desktop",
        author: "Alice",
      },
      {
        id: "9f8e7d6c5b4a3210",
        shortId: "9f8e7d6",
        date: "2026-12-10T09:00:00Z",
        message: "Initial notes",
        author: "bob",
      },
    ]);
  });

  it("handles non-arrays and skips malformed entries without a valid sha", () => {
    expect(parseCommitList(null)).toEqual([]);
    expect(parseCommitList({})).toEqual([]);
    expect(
      parseCommitList([
        null,
        { sha: "" },
        { sha: 123 },
        { sha: "1234567890abcdef", commit: {} },
      ]),
    ).toEqual([
      {
        id: "1234567890abcdef",
        shortId: "1234567",
        date: "",
        message: "",
        author: "",
      },
    ]);
  });
});

describe("formatHistoryError", () => {
  it("returns clear user-facing messages for RemoteError codes and unknown errors", () => {
    expect(formatHistoryError(new RemoteError("offline", "net down"))).toMatch(/internet|offline|reach/i);
    expect(formatHistoryError(new RemoteError("auth", "bad token"))).toMatch(/token/i);
    expect(formatHistoryError(new RemoteError("rate-limited", "429"))).toMatch(/rate limit/i);
    expect(formatHistoryError(new Error("boom"))).toBe("Couldn't load page history.");
  });
});

describe("GitHubRemote.listRevisions", () => {
  it("queries /commits with branch, encoded path, and clamped per_page", async () => {
    const urls: string[] = [];
    const remote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async (input) => {
        urls.push(String(input));
        return jsonResponse([
          {
            sha: "abcdef1234567890",
            commit: {
              message: "Sync from PC",
              committer: { date: "2026-12-12T10:00:00Z" },
              author: { name: "Octo" },
            },
          },
        ]);
      },
    });

    const revs = await remote.listRevisions("Work/Week 2.md", 250);
    expect(revs).toEqual([
      {
        id: "abcdef1234567890",
        shortId: "abcdef1",
        date: "2026-12-12T10:00:00Z",
        message: "Sync from PC",
        author: "Octo",
      },
    ]);
    expect(urls).toEqual([
      "https://api.github.com/repos/octo/notes/commits?sha=main&path=Work%2FWeek%202.md&per_page=100",
    ]);
  });

  it("returns [] on 404 or 409 (empty repo / unsynced page)", async () => {
    for (const status of [404, 409]) {
      const remote = new GitHubRemote({
        owner: "octo",
        repo: "notes",
        branch: "main",
        token: "test-token",
        fetch: async () => jsonResponse({ message: "empty" }, status),
      });
      expect(await remote.listRevisions("New.md")).toEqual([]);
    }
  });

  it("throws RemoteError auth, rate-limited, and offline on failures", async () => {
    const authRemote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async () => jsonResponse({ message: "Bad credentials" }, 401),
    });
    await expect(authRemote.listRevisions("a.md")).rejects.toMatchObject({ kind: "auth" });

    const limitRemote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async () => jsonResponse({ message: "limit" }, 403, { "x-ratelimit-remaining": "0" }),
    });
    await expect(limitRemote.listRevisions("a.md")).rejects.toMatchObject({ kind: "rate-limited" });

    const offlineRemote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(offlineRemote.listRevisions("a.md")).rejects.toMatchObject({ kind: "offline" });
  });
});

describe("GitHubRemote.readRevision", () => {
  it("reads base64 UTF-8 content (including Vietnamese and emoji) at a specific commit", async () => {
    const expected = "# Tu\u1ea7n 2 \u{1F680}\n\n- [x] Xong\n";
    const urls: string[] = [];
    const remote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async (input) => {
        urls.push(String(input));
        const b64 = encodeBase64Utf8(expected);
        // GitHub inserts line breaks every 60 chars in contents base64
        return jsonResponse({
          encoding: "base64",
          content: `${b64.slice(0, 10)}\n${b64.slice(10)}\n`,
          sha: "blob123",
        });
      },
    });

    expect(await remote.readRevision("Work/Week 2.md", "a1b2c3d4")).toBe(expected);
    expect(urls).toEqual([
      "https://api.github.com/repos/octo/notes/contents/Work/Week%202.md?ref=a1b2c3d4",
    ]);
  });

  it("falls back to git blob when Contents API omits content (files > 1 MB)", async () => {
    const urls: string[] = [];
    const remote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async (input) => {
        const url = String(input);
        urls.push(url);
        if (url.includes("/contents/")) {
          return jsonResponse({ encoding: "none", content: "", sha: "bigblobsha" });
        }
        return jsonResponse({
          encoding: "base64",
          content: encodeBase64Utf8("big file text"),
        });
      },
    });

    expect(await remote.readRevision("Big.md", "rev1")).toBe("big file text");
    expect(urls).toEqual([
      "https://api.github.com/repos/octo/notes/contents/Big.md?ref=rev1",
      "https://api.github.com/repos/octo/notes/git/blobs/bigblobsha",
    ]);
  });

  it("returns null on 404 (file did not exist at that commit)", async () => {
    const remote = new GitHubRemote({
      owner: "octo",
      repo: "notes",
      branch: "main",
      token: "test-token",
      fetch: async () => jsonResponse({ message: "Not Found" }, 404),
    });

    expect(await remote.readRevision("Gone.md", "oldsha")).toBeNull();
  });
});
