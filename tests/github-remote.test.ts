import { describe, expect, it } from "vitest";
import {
  decodeBase64Utf8,
  encodeBase64Utf8,
  GitHubRemote,
} from "../src/core/github-remote";
import { RemoteError } from "../src/core/sync-run";

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  cache: RequestCache | undefined;
}

function makeFakeFetch(
  handler: (call: RecordedCall) => Response | Promise<Response>,
) {
  const calls: RecordedCall[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body =
      typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const call: RecordedCall = {
      url,
      method: init?.method ?? "GET",
      headers,
      body,
      cache: init?.cache,
    };
    calls.push(call);
    return handler(call);
  };
  return { calls, fakeFetch };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("GitHubRemote", () => {
  const baseOpts = {
    owner: "alice",
    repo: "my-notes",
    branch: "main",
    token: "github_pat_fake_test_token",
  };

  it("sends required GitHub API headers and fetches head commit + tree", async () => {
    const { calls, fakeFetch } = makeFakeFetch((call) => {
      if (call.url.endsWith("/git/ref/heads/main")) {
        return jsonResponse({ object: { sha: "commit111" } });
      }
      if (call.url.endsWith("/git/commits/commit111")) {
        return jsonResponse({ tree: { sha: "tree222" } });
      }
      return jsonResponse({}, 404);
    });

    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    const head = await remote.getHead();

    expect(head).toEqual({ commit: "commit111", tree: "tree222" });
    expect(calls).toHaveLength(2);
    expect(calls[0].headers["Authorization"]).toBe(
      "Bearer github_pat_fake_test_token",
    );
    expect(calls[0].headers["Accept"]).toBe("application/vnd.github+json");
    expect(calls[0].headers["X-GitHub-Api-Version"]).toBe("2022-11-28");
  });

  it("returns null from getHead on 409 empty repo, and not-found on 404", async () => {
    const emptyFetch = makeFakeFetch(() =>
      jsonResponse({ message: "Git Repository is empty." }, 409),
    );
    expect(
      await new GitHubRemote({ ...baseOpts, fetch: emptyFetch.fakeFetch }).getHead(),
    ).toBe(null);

    const missingBranch = makeFakeFetch(() => jsonResponse({}, 404));
    await expect(
      new GitHubRemote({
        ...baseOpts,
        branch: "missing",
        fetch: missingBranch.fakeFetch,
      }).getHead(),
    ).rejects.toMatchObject({ kind: "not-found" });
  });

  it("getFiles reads blobs only and rejects truncated trees", async () => {
    const { calls, fakeFetch } = makeFakeFetch(() =>
      jsonResponse({
        truncated: false,
        tree: [
          { path: "Home.md", type: "blob", sha: "aaa" },
          { path: "Work", type: "tree", sha: "bbb" },
          { path: "Work/Notes.md", type: "blob", sha: "ccc" },
        ],
      }),
    );
    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    expect(await remote.getFiles("tree1")).toEqual({
      "Home.md": "aaa",
      "Work/Notes.md": "ccc",
    });
    expect(calls[0].url).toBe(
      "https://api.github.com/repos/alice/my-notes/git/trees/tree1?recursive=1",
    );

    const truncFetch = makeFakeFetch(() =>
      jsonResponse({ truncated: true, tree: [] }),
    );
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: truncFetch.fakeFetch }).getFiles(
        "tree1",
      ),
    ).rejects.toMatchObject({
      kind: "other",
      message: "The repo is too large to sync.",
    });
  });

  it("round-trips UTF-8 text including Vietnamese and emoji through getBlob and createFirstFile", async () => {
    const sample = "Ghi chú – 😀";
    const encoded = encodeBase64Utf8(sample);
    expect(decodeBase64Utf8(encoded)).toBe(sample);

    // GitHub wraps base64 output with newlines every 60 chars
    const wrapped = encoded.slice(0, 8) + "\n" + encoded.slice(8) + "\n";
    const { calls, fakeFetch } = makeFakeFetch((call) => {
      if (call.method === "GET") {
        return jsonResponse({ content: wrapped, encoding: "base64" });
      }
      return jsonResponse({ content: { sha: "abc" } }, 201);
    });

    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    expect(await remote.getBlob("sha123")).toBe(sample);

    await remote.createFirstFile("Hòa/Ghi chú.md", sample, "Sync: 1 added");
    expect(calls[1].method).toBe("PUT");
    expect(calls[1].url).toBe(
      "https://api.github.com/repos/alice/my-notes/contents/H%C3%B2a/Ghi%20ch%C3%BA.md",
    );
    expect(calls[1].body).toEqual({
      message: "Sync: 1 added",
      content: encoded,
      branch: "main",
    });
  });

  it("creates blobs, trees (with null deletions), commits, and patches ref (422 -> false)", async () => {
    let refStatus = 200;
    const { calls, fakeFetch } = makeFakeFetch((call) => {
      if (call.url.endsWith("/git/blobs")) return jsonResponse({ sha: "blob1" }, 201);
      if (call.url.endsWith("/git/trees")) return jsonResponse({ sha: "tree2" }, 201);
      if (call.url.endsWith("/git/commits")) return jsonResponse({ sha: "commit2" }, 201);
      if (call.url.includes("/git/refs/heads/")) return jsonResponse({}, refStatus);
      return jsonResponse({}, 404);
    });

    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    expect(await remote.createBlob("hello")).toBe("blob1");
    expect(calls[0].body).toEqual({ content: "hello", encoding: "utf-8" });

    expect(
      await remote.createTree("tree1", [
        { path: "a.md", sha: "blob1" },
        { path: "old.md", sha: null },
      ]),
    ).toBe("tree2");
    expect(calls[1].body).toEqual({
      base_tree: "tree1",
      tree: [
        { path: "a.md", mode: "100644", type: "blob", sha: "blob1" },
        { path: "old.md", mode: "100644", type: "blob", sha: null },
      ],
    });

    expect(await remote.createCommit("Sync: 1 edited", "tree2", "commit1")).toBe(
      "commit2",
    );
    expect(calls[2].body).toEqual({
      message: "Sync: 1 edited",
      tree: "tree2",
      parents: ["commit1"],
    });

    expect(await remote.updateRef("commit2", "commit1")).toBe(true);
    expect(calls[3].method).toBe("PATCH");
    expect(calls[3].body).toEqual({ sha: "commit2", force: false });

    refStatus = 422;
    expect(await remote.updateRef("commit2", "commit1")).toBe(false);
  });

  it("maps network, auth, rate-limit, and server errors to RemoteError kinds", async () => {
    const offlineFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: offlineFetch }).getHead(),
    ).rejects.toMatchObject({ kind: "offline" });

    const authFetch = makeFakeFetch(() => jsonResponse({}, 401)).fakeFetch;
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: authFetch }).getHead(),
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof RemoteError &&
        e.kind === "auth" &&
        e.message.includes("Update it in the account menu"),
    );

    const rl403 = makeFakeFetch(() =>
      jsonResponse({}, 403, { "x-ratelimit-remaining": "0" }),
    ).fakeFetch;
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: rl403 }).getHead(),
    ).rejects.toMatchObject({ kind: "rate-limited" });

    const rl429 = makeFakeFetch(() =>
      jsonResponse({}, 429, { "x-ratelimit-remaining": "0" }),
    ).fakeFetch;
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: rl429 }).getHead(),
    ).rejects.toMatchObject({ kind: "rate-limited" });

    const err500 = makeFakeFetch(() => jsonResponse({}, 500)).fakeFetch;
    await expect(
      new GitHubRemote({ ...baseOpts, fetch: err500 }).getHead(),
    ).rejects.toMatchObject({ kind: "other" });
  });

  it('sends cache: "no-store" on every request', async () => {
    const { calls, fakeFetch } = makeFakeFetch((call) => {
      if (call.url.endsWith("/git/ref/heads/main")) {
        return jsonResponse({ object: { sha: "commit1" } });
      }
      if (call.url.endsWith("/git/commits/commit1")) {
        return jsonResponse({ tree: { sha: "tree1" } });
      }
      if (call.url.includes("/git/trees/tree1")) {
        return jsonResponse({ truncated: false, tree: [] });
      }
      if (call.url.endsWith("/git/blobs/blob1")) {
        return jsonResponse({ content: encodeBase64Utf8("hi"), encoding: "base64" });
      }
      if (call.url.endsWith("/git/blobs")) return jsonResponse({ sha: "blob2" }, 201);
      if (call.url.endsWith("/git/trees")) return jsonResponse({ sha: "tree2" }, 201);
      if (call.url.endsWith("/git/commits")) return jsonResponse({ sha: "commit2" }, 201);
      if (call.url.includes("/git/refs/heads/")) return jsonResponse({}, 200);
      if (call.url.includes("/contents/")) return jsonResponse({}, 201);
      return jsonResponse({}, 404);
    });

    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    await remote.getHead();
    await remote.getFiles("tree1");
    await remote.getBlob("blob1");
    await remote.createBlob("hi");
    await remote.createTree("tree1", [{ path: "a.md", sha: "blob2" }]);
    await remote.createCommit("Sync: 1 added", "tree2", "commit1");
    await remote.updateRef("commit2", "commit1");
    await remote.createFirstFile("Home.md", "hi", "Sync: 1 added");

    expect(calls).toHaveLength(9);
    for (const call of calls) {
      expect(call.cache).toBe("no-store");
    }
  });

  it("batches text blob reads via GitHub GraphQL getBlobs with dedupe, chunking, and fallback", async () => {
    const sha1 = "a".repeat(40);
    const sha2 = "b".repeat(40);
    const sha3 = "c".repeat(40);
    const { calls, fakeFetch } = makeFakeFetch((call) => {
      if (call.url === "https://api.github.com/graphql") {
        const body = call.body as { query: string; variables: { owner: string; name: string } };
        expect(body.variables).toEqual({ owner: "alice", name: "my-notes" });
        if (body.query.includes(sha1)) {
          return jsonResponse({
            data: {
              repository: {
                b0: { text: "Page 1 content" },
                b1: { text: null },
              },
            },
          });
        }
        return jsonResponse({
          data: {
            repository: {
              b0: { text: "Page 3 content" },
            },
          },
        });
      }
      if (call.url.endsWith(`/git/blobs/${sha2}`)) {
        return jsonResponse({ content: encodeBase64Utf8("Fallback 2"), encoding: "base64" });
      }
      return jsonResponse({}, 404);
    });

    const remote = new GitHubRemote({ ...baseOpts, fetch: fakeFetch });
    const blobs = await remote.getBlobs([sha1, sha2, sha1, sha3], 2);

    expect(blobs).toEqual({
      [sha1]: "Page 1 content",
      [sha2]: "Fallback 2",
      [sha3]: "Page 3 content",
    });
    // 2 GraphQL batch requests (size 2 for 3 unique OIDs) + 1 REST fallback for null text
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toBe("https://api.github.com/graphql");
    expect(calls[1].url).toBe("https://api.github.com/graphql");
    expect(calls[2].url).toContain(`/git/blobs/${sha2}`);
  });
});
