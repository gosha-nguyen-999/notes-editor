import { describe, expect, it } from "vitest";
import { deriveCodeChallenge } from "../src/core/google-auth";
import { gitBlobSha, type ShaMap } from "../src/core/sync-plan";
import type { Remote, RemoteHead, TreeChange } from "../src/core/sync-run";
import {
  isAllowedRedirectUri,
  signToken,
  verifyOAuthAccessToken,
  verifySignedToken,
} from "../mcp-server/oauth";
import { handleWorkerRequest, type WorkerEnv } from "../mcp-server/worker";

class MinimalRemote implements Remote {
  private files: ShaMap = {};
  private blobs = new Map<string, string>();
  async seed(items: Record<string, string>) {
    for (const [k, v] of Object.entries(items)) {
      const sha = await gitBlobSha(v);
      this.files[k] = sha;
      this.blobs.set(sha, v);
    }
  }
  async getHead(): Promise<RemoteHead | null> {
    return { commit: "c1", tree: "t1" };
  }
  async getFiles(): Promise<ShaMap> {
    return { ...this.files };
  }
  async getBlob(sha: string): Promise<string> {
    return this.blobs.get(sha) ?? "";
  }
  async createBlob(text: string): Promise<string> {
    return gitBlobSha(text);
  }
  async createTree(_base: string, _changes: TreeChange[]): Promise<string> {
    return "t2";
  }
  async createCommit(): Promise<string> {
    return "c2";
  }
  async updateRef(): Promise<boolean> {
    return true;
  }
  async createFirstFile(): Promise<void> {}
}

describe("OAuth 2.1 helpers (oauth.ts)", () => {
  it("validates redirect URIs strictly", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(
      true,
    );
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:3000/callback")).toBe(true);

    expect(isAllowedRedirectUri("http://evil.example.com/callback")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirectUri("not-a-url")).toBe(false);
  });

  it("signs and verifies HMAC-SHA256 tokens and rejects tampered or expired ones", async () => {
    const secret = "test-signing-secret-123";
    const nowMs = 1_700_000_000_000;
    const exp = Math.floor(nowMs / 1000) + 60;

    const tok = await signToken({ typ: "access", mode: "read-write", exp }, secret);
    expect(await verifySignedToken(tok, secret, nowMs)).toEqual({
      typ: "access",
      mode: "read-write",
      exp,
    });
    expect(await verifyOAuthAccessToken(tok, secret, nowMs)).toBe("read-write");

    // Wrong secret or tampered token fails
    expect(await verifySignedToken(tok, "wrong-secret", nowMs)).toBe(null);
    expect(await verifySignedToken(`${tok}x`, secret, nowMs)).toBe(null);

    // Expired token fails
    expect(await verifyOAuthAccessToken(tok, secret, nowMs + 120_000)).toBe(null);
  });
});

describe("Cloudflare Worker OAuth 2.1 + Bearer MCP end-to-end (worker.ts)", () => {
  const BASE = "https://notes-mcp.example.workers.dev";
  const env: WorkerEnv = {
    GITHUB_OWNER: "alice",
    GITHUB_REPO: "notes",
    GITHUB_BRANCH: "main",
    GITHUB_TOKEN: "ghp_fake",
    MCP_RW_TOKEN: "static-rw-key",
    MCP_RO_TOKEN: "static-ro-key",
    OAUTH_PASSPHRASE: "my-secret-passphrase",
    OAUTH_SIGNING_SECRET: "worker-hmac-secret",
  };

  it("serves health, OAuth discovery, DCR, PKCE authorize/token/refresh, and both OAuth + static Bearer MCP calls", async () => {
    const remote = new MinimalRemote();
    await remote.seed({ "Home.md": "# Home\nHello MCP\n" });
    const now = () => 1_700_000_000_000;
    const call = (req: Request) => handleWorkerRequest(req, env, { remote, now });

    // 1. Health endpoint
    const health = await call(new Request(`${BASE}/health`));
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });

    // 2. Unauthenticated /mcp returns 401 with resource_metadata pointer
    const unauth = await call(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource"`,
    );

    // 3. Discovery endpoints
    const prMeta = (await (
      await call(new Request(`${BASE}/.well-known/oauth-protected-resource`))
    ).json()) as { resource: string; authorization_servers: string[] };
    expect(prMeta.resource).toBe(`${BASE}/mcp`);
    expect(prMeta.authorization_servers).toEqual([BASE]);

    const asMeta = (await (
      await call(new Request(`${BASE}/.well-known/oauth-authorization-server`))
    ).json()) as {
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
    };
    expect(asMeta.authorization_endpoint).toBe(`${BASE}/oauth/authorize`);
    expect(asMeta.token_endpoint).toBe(`${BASE}/oauth/token`);
    expect(asMeta.registration_endpoint).toBe(`${BASE}/oauth/register`);

    // 4. Dynamic client registration
    const redirectUri = "https://claude.ai/api/mcp/auth_callback";
    const regRes = await call(
      new Request(`${BASE}/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [redirectUri],
        }),
      }),
    );
    expect(regRes.status).toBe(201);
    const reg = (await regRes.json()) as { client_id: string };
    expect(reg.client_id).toBeTruthy();

    // 5. Authorize form GET + POST (wrong passphrase -> 401; right -> 302 with code)
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await deriveCodeChallenge(verifier);

    const formGet = await call(
      new Request(
        `${BASE}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(reg.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=xyz`,
      ),
    );
    expect(formGet.status).toBe(200);
    expect(await formGet.text()).toContain("passphrase");

    const badPass = await call(
      new Request(`${BASE}/oauth/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: challenge,
          state: "xyz",
          mode: "read-write",
          passphrase: "wrong",
        }).toString(),
      }),
    );
    expect(badPass.status).toBe(401);

    const goodPass = await call(
      new Request(`${BASE}/oauth/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: challenge,
          state: "xyz",
          mode: "read-write",
          passphrase: "my-secret-passphrase",
        }).toString(),
      }),
    );
    expect(goodPass.status).toBe(302);
    const loc = new URL(goodPass.headers.get("Location")!);
    expect(loc.origin + loc.pathname).toBe(redirectUri);
    expect(loc.searchParams.get("state")).toBe("xyz");
    const code = loc.searchParams.get("code")!;
    expect(code).toBeTruthy();

    // 6. Token exchange: wrong verifier fails; right verifier succeeds
    const badVerifier = await call(
      new Request(`${BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: "wrong-verifier-value-that-does-not-match-challenge",
        }).toString(),
      }),
    );
    expect(badVerifier.status).toBe(400);

    const tokenRes = await call(
      new Request(`${BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }).toString(),
      }),
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
    };

    // 7. Use OAuth access_token on /mcp -> sees all 8 tools
    const mcpOAuthRes = await call(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokens.access_token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      }),
    );
    expect(mcpOAuthRes.status).toBe(200);
    const mcpOAuth = (await mcpOAuthRes.json()) as {
      result: { tools: { name: string }[] };
    };
    expect(mcpOAuth.result.tools).toHaveLength(8);

    // 8. Refresh token issues a fresh working access_token
    const refreshRes = await call(
      new Request(`${BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
        }).toString(),
      }),
    );
    expect(refreshRes.status).toBe(200);
    const refreshed = (await refreshRes.json()) as { access_token: string };
    expect(refreshed.access_token).toBeTruthy();

    // 9. Static read-only Bearer token also works on /mcp and sees only 4 read-only tools
    const mcpRoRes = await call(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer static-ro-key",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
      }),
    );
    expect(mcpRoRes.status).toBe(200);
    const mcpRo = (await mcpRoRes.json()) as {
      result: { tools: { name: string }[] };
    };
    expect(mcpRo.result.tools).toHaveLength(4);
  });

  it("sends a User-Agent header and trims GitHub env vars on Worker fetch calls", async () => {
    const captured: { url: string; headers: Headers; cache?: RequestCache }[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      captured.push({
        url,
        headers: new Headers(init?.headers),
        cache: init?.cache,
      });
      if (url.endsWith("/git/ref/heads/main")) {
        return new Response(JSON.stringify({ object: { sha: "commit-1" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/git/commits/commit-1")) {
        return new Response(JSON.stringify({ tree: { sha: "tree-1" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/git/trees/tree-1")) {
        return new Response(
          JSON.stringify({
            truncated: false,
            tree: [{ path: "Home.md", type: "blob", sha: "blob-1" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const res = await handleWorkerRequest(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer static-rw-key",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_pages", arguments: {} },
        }),
      }),
      {
        GITHUB_OWNER: " alice \r\n",
        GITHUB_REPO: " my-notes \n",
        GITHUB_BRANCH: " main ",
        GITHUB_TOKEN: " ghp_test_token \r\n",
        MCP_RW_TOKEN: "static-rw-key",
      },
      { fetch: mockFetch },
    );

    expect(res.status).toBe(200);
    expect(captured.length).toBeGreaterThanOrEqual(3);
    expect(captured[0].url).toBe(
      "https://api.github.com/repos/alice/my-notes/git/ref/heads/main",
    );
    expect(captured[0].headers.get("User-Agent")).toBe("notes-editor-mcp");
    expect(captured[0].headers.get("Authorization")).toBe("Bearer ghp_test_token");
    expect(captured[0].cache).toBeUndefined();
  });
});
