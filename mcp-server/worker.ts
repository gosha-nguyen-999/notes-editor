import { GitHubRemote } from "../src/core/github-remote";
import type { Remote } from "../src/core/sync-run";
import { createMcpHandler } from "./mcp-handler";
import { GitHubNotesBackend } from "./notes-backend";
import { handleOAuthRequest, verifyOAuthAccessToken } from "./oauth";

export interface WorkerEnv {
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH?: string;
  GITHUB_TOKEN: string;
  MCP_RW_TOKEN?: string;
  MCP_RO_TOKEN?: string;
  OAUTH_PASSPHRASE?: string;
  OAUTH_SIGNING_SECRET?: string;
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  deps?: { remote?: Remote; now?: () => number },
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = url.origin;
  const nowFn = deps?.now ?? Date.now;

  if ((path === "/" || path === "/health") && request.method === "GET") {
    return new Response(
      JSON.stringify({ ok: true, service: "notes-editor-mcp" }),
      {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }

  const oauthEnabled =
    typeof env.OAUTH_PASSPHRASE === "string" && env.OAUTH_PASSPHRASE.length > 0;
  const signingSecret =
    env.OAUTH_SIGNING_SECRET && env.OAUTH_SIGNING_SECRET.length > 0
      ? env.OAUTH_SIGNING_SECRET
      : (env.OAUTH_PASSPHRASE ?? "");

  if (oauthEnabled) {
    const oauthRes = await handleOAuthRequest(request, {
      passphrase: env.OAUTH_PASSPHRASE!,
      signingSecret,
      now: nowFn,
    });
    if (oauthRes !== null) {
      return oauthRes;
    }
  }

  if (path === "/mcp") {
    const remote =
      deps?.remote ??
      new GitHubRemote({
        owner: env.GITHUB_OWNER,
        repo: env.GITHUB_REPO,
        branch: env.GITHUB_BRANCH || "main",
        token: env.GITHUB_TOKEN,
      });

    const backend = new GitHubNotesBackend(remote, () => new Date(nowFn()));
    const mcpHandler = createMcpHandler({
      backend,
      auth: {
        readWriteToken: env.MCP_RW_TOKEN,
        readOnlyToken: env.MCP_RO_TOKEN,
        verifyBearer: oauthEnabled
          ? (token) => verifyOAuthAccessToken(token, signingSecret, nowFn())
          : undefined,
      },
    });

    const response = await mcpHandler(request);
    if (response.status === 401 && oauthEnabled) {
      const headers = new Headers(response.headers);
      headers.set(
        "WWW-Authenticate",
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      );
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    return response;
  }

  return new Response(JSON.stringify({ error: "not_found" }), {
    status: 404,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
