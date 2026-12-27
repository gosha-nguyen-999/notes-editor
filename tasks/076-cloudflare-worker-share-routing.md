# Task 076: Cloudflare Worker Entry Point (`wrangler.jsonc`) & CORS for `/api/share/*`

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Make the existing Cloudflare **Workers** deployment (`npx wrangler deploy`) serve **both** the static web app (`dist/`) **and** the `/api/share/*` public-links backend automatically — without requiring a separate Cloudflare Pages project, without committing any private KV namespace IDs to git, and with CORS enabled on `/api/share/*` so Windows and Android apps can also use the same endpoint later.

Keep `functions/api/share/[[id]].ts` intact so Cloudflare Pages continues to work too.

## Read first
- `src/share/handler.ts` and `functions/api/share/[[id]].ts`.
- `docs/WEB-DEPLOY.md`.
- `package.json` and `tsconfig.json`.
- `AGENTS.md` (zero new npm or Cargo dependencies; never edit `tests/`; no real tokens or account/KV IDs in git).

## Steps

### 1. Add CORS headers & `OPTIONS` preflight to `src/share/handler.ts`
- Define standard CORS headers:
  - `Access-Control-Allow-Origin: *`
  - `Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS`
  - `Access-Control-Allow-Headers: Content-Type, Authorization`
- Include these CORS headers on every response returned by `handleShareRequest` (including `503` when `kv === null`, errors, and success responses).
- Handle `OPTIONS` requests at the top of `handleShareRequest` (even when `kv === null`) by returning `204 No Content` with the CORS headers and `Access-Control-Max-Age: 86400`.

### 2. Create `src/share/worker.ts` (Cloudflare Worker entry point)
- Pure Web Standard TypeScript (no `@cloudflare/workers-types` dependency; passes `npm run typecheck`):
- Export:
  - `export interface AssetsBinding { fetch(request: Request): Promise<Response>; }`
  - `export interface ShareWorkerEnv { ASSETS?: AssetsBinding; PUBLIC_SHARES?: ShareKvStore; }`
  - `export async function handleWorkerFetch(request: Request, env: ShareWorkerEnv): Promise<Response>`
    - If `url.pathname === "/api/share"` or `url.pathname.startsWith("/api/share/")`, delegate to `handleShareRequest(request, env.PUBLIC_SHARES ?? null)`.
    - Otherwise, if `env.ASSETS` is present, return `env.ASSETS.fetch(request)`.
    - Otherwise return `new Response("Not found", { status: 404 })`.
  - Default export `{ fetch: handleWorkerFetch }`.

### 3. Create `wrangler.jsonc` at the repository root
- Configure Cloudflare Workers with Static Assets so static files are served at the edge with zero Worker invocations and `/api/*` invokes `src/share/worker.ts`:
  ```jsonc
  {
    "name": "notes-editor",
    "main": "src/share/worker.ts",
    "compatibility_date": "2026-01-01",
    "keep_vars": true,
    "assets": {
      "directory": "./dist",
      "binding": "ASSETS",
      "not_found_handling": "single-page-application",
      "run_worker_first": ["/api/*"]
    }
  }
  ```
- Do **NOT** hardcode any real KV namespace ID in `wrangler.jsonc`.

### 4. Add `scripts/deploy-worker.mjs` and `"deploy:worker"` npm script
- Because `wrangler deploy` overwrites remote bindings not declared in config, add a small zero-dependency Node script `scripts/deploy-worker.mjs` (and `"deploy:worker": "node scripts/deploy-worker.mjs"` in `package.json`) that:
  - Reads `wrangler.jsonc` (stripping line/block comments cleanly before `JSON.parse`).
  - Checks `process.env.PUBLIC_SHARES_KV_ID?.trim()`.
  - If set (validating it matches `/^[a-f0-9]{32}$/i`, exiting with a clear error message if malformed):
    - Writes a temporary config inside gitignored `dist/.wrangler-deploy.json` pointing `"main"` to `"../src/share/worker.ts"` and `"assets.directory"` to `"."`, plus `"kv_namespaces": [{ "binding": "PUBLIC_SHARES", "id": kvId }]`.
    - Runs `npx wrangler deploy --config dist/.wrangler-deploy.json` (forwarding any extra CLI args), then deletes `dist/.wrangler-deploy.json` in a `finally` block.
  - If `PUBLIC_SHARES_KV_ID` is not set:
    - Runs `npx wrangler deploy` directly (forwarding any extra CLI args).
- On Windows, use `npx.cmd` (`process.platform === "win32" ? "npx.cmd" : "npx"`).

### 5. Update `docs/WEB-DEPLOY.md`
- Document **Cloudflare Workers (recommended — Cloudflare's default Git deploy)** clearly right alongside Cloudflare Pages:
  - Build command: `npm run build`
  - Deploy command: `npm run deploy:worker` (or `npx wrangler deploy` if not using public links yet)
  - Build variables: `VITE_GOOGLE_WEB_CLIENT_ID` (optional, for Google sign-in) and `PUBLIC_SHARES_KV_ID` (the 32-character Workers KV namespace ID, so `PUBLIC_SHARES` survives every Git redeploy without ever committing your KV ID to git).

## Screenshots
None required (backend/deployment config only; no UI changes).

## Tests
`tests/cloudflare-worker-share.test.ts` covers:
- `handleWorkerFetch` routes `/api/share` and `/api/share/<id>` to `handleShareRequest` (full create/get/503 flow).
- `handleWorkerFetch` forwards non-API requests (`/`, `/assets/index.js`) to `env.ASSETS.fetch` and returns 404 when `ASSETS` is absent.
- `OPTIONS /api/share` returns `204` with CORS headers even when `kv === null`; `GET`/`POST`/`503` responses include `Access-Control-Allow-Origin: *`.
- `wrangler.jsonc` parses cleanly (after comment stripping) and declares `main: "src/share/worker.ts"`, `assets.directory: "./dist"`, `assets.binding: "ASSETS"`, `assets.not_found_handling: "single-page-application"`, and `assets.run_worker_first` containing `"/api/*"`, with no hardcoded KV IDs.
- `scripts/deploy-worker.mjs`, `package.json`, and `docs/WEB-DEPLOY.md` wire `PUBLIC_SHARES_KV_ID` and `deploy:worker`.

Run:
- `npx vitest run tests/cloudflare-worker-share.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Enabling the Share UI inside Windows and Android apps (can be planned next as Task 077 if wanted).
- Removing `functions/api/share/[[id]].ts` (keep it so Cloudflare Pages still works).
- Any new npm or Cargo dependencies.

## Done when
- [x] `src/share/handler.ts` adds CORS headers and `OPTIONS` 204 preflight handling.
- [x] `src/share/worker.ts` exports `handleWorkerFetch` and default `{ fetch }` routing `/api/share*` and falling back to `env.ASSETS`.
- [x] `wrangler.jsonc` configures Workers Static Assets (`dist/` + `src/share/worker.ts` + `run_worker_first: ["/api/*"]`) with no hardcoded KV IDs.
- [x] `scripts/deploy-worker.mjs` and `"deploy:worker"` in `package.json` support `PUBLIC_SHARES_KV_ID` cleanly without modifying tracked files.
- [x] `docs/WEB-DEPLOY.md` documents the Cloudflare Workers deploy + `PUBLIC_SHARES_KV_ID` setup.
- [x] `tests/cloudflare-worker-share.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
