# Task 063: Cloudflare Worker deployment wrapper, OAuth 2.1 + PKCE & deploy guide

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Complete **Feature 7 (Remote MCP server on Cloudflare Workers)** so the user can deploy `mcp-server/` to Cloudflare Workers' free tier in 3 commands and connect **both** CLI/desktop clients (Antigravity, Claude Code, Gemini CLI via Bearer token) **and** Claude.ai web/mobile Custom Connectors (via OAuth 2.1 + PKCE) — with **zero changes to `src/` or `src-tauri/`** and **zero new npm dependencies**:
1. **Stateless HMAC-SHA256 OAuth 2.1 + PKCE (`mcp-server/oauth.ts`):** implements RFC 9728 (`/.well-known/oauth-protected-resource`), RFC 8414 (`/.well-known/oauth-authorization-server`), Dynamic Client Registration (`/oauth/register`), passphrase-gated consent form (`/oauth/authorize`), and PKCE S256 token/refresh exchange (`/oauth/token`) using Web Crypto `HMAC-SHA256` (no KV store required!).
2. **Cloudflare Worker entry point & config (`mcp-server/worker.ts`, `mcp-server/wrangler.toml`):** routes OAuth + `/mcp` + `/health`, wires `GitHubRemote` + `GitHubNotesBackend` + `createMcpHandler` with both static Bearer tokens (`MCP_RW_TOKEN`, `MCP_RO_TOKEN`) and OAuth 2.1 Bearer tokens, and includes `resource_metadata` in `WWW-Authenticate` on `401`.
3. **Guides (`mcp-server/README.md`, `docs/NOTES-FORMAT.md`):** step-by-step Cloudflare Workers deploy guide (with the privacy warning from `docs/DECISIONS.md`), client setup snippets (Antigravity, Claude Code, Gemini CLI, Claude.ai web/mobile), and `docs/NOTES-FORMAT.md` documenting the notes repo conventions.

## Read first
- `mcp-server/mcp-handler.ts`, `mcp-server/notes-backend.ts`.
- `src/core/google-auth.ts` (`base64UrlEncode`, `deriveCodeChallenge` — reusable pure Web Crypto helpers!).
- `src/core/github-remote.ts` (`GitHubRemote`).
- `AGENTS.md` (zero new dependencies, zero changes to `src/` or `src-tauri/`, never commit real secrets or repo names).

## Steps

### 1. Stateless OAuth 2.1 + PKCE (`mcp-server/oauth.ts`)
Pure TypeScript using standard Web Crypto (`crypto.subtle` HMAC-SHA256) and Web `Request` / `Response`. `tests/mcp-worker-oauth.test.ts` relies on these exact exports:
```ts
import type { AccessMode } from "./mcp-handler";

export interface OAuthServerConfig {
  /** Passphrase checked on POST /oauth/authorize to approve granting an AI client access. */
  passphrase: string;
  /** Secret used to sign authorization codes, access tokens, and refresh tokens (HMAC-SHA256). */
  signingSecret: string;
  /** Optional clock override for deterministic tests. */
  now?: () => number;
}

export function isAllowedRedirectUri(uri: string): boolean;

export function signToken(
  payload: Record<string, unknown>,
  signingSecret: string,
): Promise<string>;

export function verifySignedToken<T extends Record<string, unknown>>(
  token: string,
  signingSecret: string,
  nowMs?: number,
): Promise<T | null>;

export function verifyOAuthAccessToken(
  token: string,
  signingSecret: string,
  nowMs?: number,
): Promise<AccessMode | null>;

export function handleOAuthRequest(
  request: Request,
  config: OAuthServerConfig,
): Promise<Response | null>;
```
Exact rules:
- **`isAllowedRedirectUri(uri)`:** allows `https://` URLs (non-empty host) OR `http://127.0.0.1` / `http://localhost` (for local testing); rejects `javascript:`, `data:`, plain `http://` on non-localhost, or malformed URLs.
- **`signToken` / `verifySignedToken`:** `base64url(json(payload)) + "." + base64url(HMAC-SHA256(data, signingSecret))`. `verifySignedToken` verifies signature in constant time (`constantTimeEqual`) and rejects if `typeof payload.exp === "number" && payload.exp <= Math.floor(nowMs / 1000)`.
- **`verifyOAuthAccessToken`:** verifies token signature & expiry, checks `payload.typ === "access"` and `payload.mode === "read-only" || payload.mode === "read-write"`, returns `payload.mode` or `null`.
- **`handleOAuthRequest(request, config)`** returns `null` for non-OAuth paths, or handles:
  - `GET /.well-known/oauth-protected-resource` (and `/.well-known/oauth-protected-resource/mcp`): returns `{ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"] }`.
  - `GET /.well-known/oauth-authorization-server`: returns RFC 8414 metadata (`issuer`, `authorization_endpoint`, `token_endpoint`, `registration_endpoint`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`).
  - `POST /oauth/register`: validates `redirect_uris` (non-empty array where every URI passes `isAllowedRedirectUri`), returns `201` with `{ client_id, client_name, redirect_uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }`.
  - `GET /oauth/authorize`: validates `response_type=code`, `redirect_uri` (`isAllowedRedirectUri`), `code_challenge`, `code_challenge_method=S256`; returns `200 text/html` minimal login form with hidden fields (`client_id`, `redirect_uri`, `code_challenge`, `state`), passphrase input, and access-mode selector (`read-write` / `read-only`).
  - `POST /oauth/authorize` (`application/x-www-form-urlencoded`): checks `passphrase` with `constantTimeEqual` against `config.passphrase` (returns `401 text/html` on mismatch); on match, signs a 5-minute `typ: "code"` token containing `{ typ: "code", clientId, redirectUri, codeChallenge, mode, exp }` and returns `302 Found` to `${redirectUri}?code=...&state=...`.
  - `POST /oauth/token` (`application/x-www-form-urlencoded`):
    - `grant_type=authorization_code`: verifies signed `code` (`typ === "code"`), checks `redirect_uri === payload.redirectUri`, verifies `await deriveCodeChallenge(code_verifier) === payload.codeChallenge` (using `constantTimeEqual`), and returns `200` `{ access_token, token_type: "Bearer", expires_in: 3600, refresh_token, scope: payload.mode }`.
    - `grant_type=refresh_token`: verifies signed `refresh_token` (`typ === "refresh"`), and returns fresh `access_token` (1 h) + `refresh_token` (30 d).
    - Invalid/expired code, wrong `code_verifier`, or bad grant → `400` `{ error: "invalid_grant", error_description: "..." }`.

### 2. Cloudflare Worker entry point & config (`mcp-server/worker.ts`, `mcp-server/wrangler.toml`)
- **`mcp-server/worker.ts`:**
  - Export `WorkerEnv` interface:
    ```ts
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
    ```
  - Export `handleWorkerRequest(request: Request, env: WorkerEnv, deps?: { remote?: Remote; now?: () => number }): Promise<Response>` AND default export `{ fetch: (request: Request, env: WorkerEnv) => handleWorkerRequest(request, env) }`.
  - Routing:
    - `GET /` or `GET /health` → `200` `{ ok: true, service: "notes-editor-mcp" }`.
    - If `OAUTH_PASSPHRASE` is configured, delegate OAuth/well-known routes to `handleOAuthRequest` (using `OAUTH_SIGNING_SECRET || OAUTH_PASSPHRASE` as signing secret).
    - `/mcp` → delegate to `createMcpHandler` with `readWriteToken: env.MCP_RW_TOKEN`, `readOnlyToken: env.MCP_RO_TOKEN`, and `verifyBearer` calling `verifyOAuthAccessToken` when OAuth is enabled. If `401`, enhance `WWW-Authenticate` header to include `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` so Claude.ai auto-discovers OAuth!
    - Any other path → `404`.
- **`mcp-server/wrangler.toml`:**
  - Clean Cloudflare Workers config (`name = "notes-editor-mcp"`, `main = "worker.ts"`, `compatibility_date = "2026-01-01"`), with placeholder `[vars]` (`GITHUB_OWNER = "your-github-username"`, `GITHUB_REPO = "your-notes-repo"`, `GITHUB_BRANCH = "main"`) and comments listing every secret to set via `wrangler secret put` (NO real usernames, repo names, or secrets!).

### 3. Deploy guide & `NOTES-FORMAT.md` (`mcp-server/README.md`, `docs/NOTES-FORMAT.md`)
- **`mcp-server/README.md`:**
  - Clear privacy warning at the top (matching `docs/DECISIONS.md`: connecting an AI sends note contents to that AI provider; use a dedicated repo-scoped token, start read-only if desired, keep passwords out of notes).
  - Step-by-step Cloudflare Workers deploy instructions (`wrangler.toml` vars, `npx wrangler login`, `npx wrangler secret put ...`, `npx wrangler deploy`).
  - Exact connection snippets for **Antigravity / Claude Code / Gemini CLI** (Bearer token) and **Claude.ai web & mobile** (OAuth 2.1 Custom Connector).
- **`docs/NOTES-FORMAT.md`:**
  - Concise reference for AI agents working with a Notes Editor repo (`X.md` + `X/` hierarchy, naming rules, `<details>` toggles, `- [ ]` checkboxes, `[[Page links]]`, `<Page>/.assets/` attachments, and "do not edit `.notes-editor/` or `.trash/` directly").

## Screenshots
None (headless Cloudflare Worker + OAuth endpoints + docs).

## Tests
- `tests/mcp-worker-oauth.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Running `wrangler deploy` or putting any real secrets/repo names in git.
- Any changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`.

## Done when
- [x] `mcp-server/oauth.ts` implements stateless HMAC-SHA256 OAuth 2.1 + PKCE discovery, registration, authorize, and token/refresh endpoints.
- [x] `mcp-server/worker.ts` and `mcp-server/wrangler.toml` wire OAuth + Bearer auth + `/mcp` + `/health`.
- [x] `mcp-server/README.md` and `docs/NOTES-FORMAT.md` written cleanly with privacy warning and step-by-step deploy guide.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass with zero changes to `src/` or `src-tauri/`.
- [x] Pull request opened with the description from `AGENTS.md`.
