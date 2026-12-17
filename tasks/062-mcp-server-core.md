# Task 062: Remote MCP server core — GitHub notes backend, 8 tools & Streamable HTTP JSON-RPC 2.0

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the core, runtime-agnostic (Cloudflare Workers + Node compatible) **Remote MCP server** under `mcp-server/` with **zero changes to `src/` or `src-tauri/`** and **zero new npm dependencies**:
1. **GitHub-backed notes service (`mcp-server/notes-backend.ts`):** reuses our existing pure TypeScript `src/core/` modules (`Remote`, `cleanPageName`, `findClash`, `compareNatural`, `searchPages`, `cleanSnippet`, `findPageLinks`, `remapPageLinks`, `parseFavorites`, `serializeFavorites`, `remapFavoritesInside`, `forgetFavoritesInside`) to perform safe, atomic GitHub reads and commits for all 8 MCP tools.
2. **MCP Streamable HTTP protocol handler (`mcp-server/mcp-handler.ts`):** implements MCP JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`) over standard Web `Request` / `Response`, with constant-time Bearer token auth supporting separate **read-write** and **read-only** tokens (so an AI client with a read-only token cannot call write tools or even see them mutated).

*(Task 063 will add the Cloudflare Worker entry point, `wrangler.toml`, OAuth 2.1 + PKCE for Claude.ai web/mobile, `NOTES-FORMAT.md`, and the step-by-step deploy guide.)*

## Read first
- `src/core/sync-run.ts` (`Remote`, `RemoteHead`, `TreeChange`, `RemoteError`) and `src/core/github-remote.ts`.
- `src/core/names.ts`, `src/core/pages.ts`, `src/core/page-links.ts`, `src/core/search.ts`, `src/core/favorites.ts`, `src/core/trash.ts` (note `.trash/<id>/.item.json` format!).
- `AGENTS.md` (no new dependencies, no changes to `src/` or `src-tauri/`, never log or hardcode real tokens).

## Steps

### 1. GitHub-backed notes backend (`mcp-server/notes-backend.ts`)
Pure TypeScript using only Web APIs + imports from `../src/core/...`. `tests/mcp-server-core.test.ts` relies on these exact exports:
```ts
import type { Remote } from "../src/core/sync-run";

export interface PageTreeSummary {
  name: string;
  path: string;
  children: PageTreeSummary[];
}

export interface ReadPageResult {
  path: string;
  sha: string;
  content: string;
  subPages: string[];
  backlinks: string[];
}

export interface SearchNoteHit {
  path: string;
  titleMatch: boolean;
  matchCount: number;
  snippets: { text: string; line: number }[];
}

export interface WritePageResult {
  path: string;
  sha: string;
  commit: string;
}

export interface MovePageResult {
  from: string;
  to: string;
  movedCount: number;
  linksUpdated: number;
  commit: string;
}

export interface TrashPageResult {
  trashedPath: string;
  trashId: string;
  subPageCount: number;
  commit: string;
}

export class NotesBackendError extends Error {
  readonly code:
    | "invalid-path"
    | "not-found"
    | "already-exists"
    | "conflict"
    | "remote-error";
  constructor(
    code:
      | "invalid-path"
      | "not-found"
      | "already-exists"
      | "conflict"
      | "remote-error",
    message: string,
  );
}

export function validateNotePath(rawPath: string): string;

export class GitHubNotesBackend {
  constructor(remote: Remote, now?: () => Date);
  listPages(folder?: string): Promise<PageTreeSummary[]>;
  searchNotes(query: string, limit?: number): Promise<SearchNoteHit[]>;
  readPage(pagePath: string): Promise<ReadPageResult>;
  listFavorites(): Promise<string[]>;
  createPage(opts: {
    parent?: string;
    name: string;
    content?: string;
  }): Promise<WritePageResult>;
  editPage(opts: {
    path: string;
    mode: "replace" | "append";
    content: string;
    expectedSha?: string;
  }): Promise<WritePageResult>;
  moveOrRenamePage(opts: {
    from: string;
    newParent?: string;
    newName?: string;
  }): Promise<MovePageResult>;
  trashPage(pagePath: string): Promise<TrashPageResult>;
}
```
Exact rules:
- **`validateNotePath(rawPath)`:**
  - Trims, normalizes `\` → `/`, strips leading/trailing `/`, strips optional `.md` suffix.
  - Rejects empty path, any segment equal to `.` or `..`, any segment starting with `.` (blocks `.git`, `.notes-editor`, `.trash`, `.assets`), or any segment failing `cleanPageName`. Throws `NotesBackendError("invalid-path", ...)`.
- **`listPages(folder?)`:**
  - Fetches repo tree via `remote.getHead()` + `remote.getFiles(head.tree)` (empty repo → `[]`).
  - Builds a natural-sorted (`compareNatural`) nested `PageTreeSummary[]` tree of all synced `.md` pages (excluding `.trash/`, `.notes-editor/`, `.assets/`). If `folder` is given (validated), returns children of that folder (or throws `"not-found"` if missing).
- **`searchNotes(query, limit = 20)`:**
  - Downloads `.md` blobs for synced pages, runs `searchPages(pages, query)`, cleans snippets with `cleanSnippet(s)`, and returns at most `limit` hits.
- **`readPage(pagePath)`:**
  - Validates `pagePath`, fetches `${path}.md` blob + SHA (throws `"not-found"` if missing).
  - Returns `{ path, sha, content, subPages, backlinks }` where `subPages` are direct child page paths sorted naturally and `backlinks` are sorted page paths whose Markdown contains a `[[Page link]]` targeting `path` (via `findPageLinks`).
- **`listFavorites()`:**
  - Reads `.notes-editor/favorites.json` via `parseFavorites` and returns only paths that still exist as `.md` files in the tree.
- **`createPage({ parent, name, content })`:**
  - Cleans `name` with `cleanPageName(name)` (throws `"invalid-path"` if rejected); validates optional `parent`.
  - Checks sibling clash with `findClash` (case-insensitive, throws `"already-exists"` if clashing).
  - Creates blob, tree change, commit (`Create <path>`), and calls `remote.updateRef` (throws `"conflict"` if branch moved).
  - Handles empty repo gracefully via `remote.createFirstFile` if `head === null`.
- **`editPage({ path, mode, content, expectedSha })`:**
  - Validates `path`, ensures `${path}.md` exists (throws `"not-found"` if missing).
  - If `expectedSha` is provided and `expectedSha !== currentSha`, throws `NotesBackendError("conflict", ...)` without writing!
  - For `mode === "append"`, downloads current text and joins with `"\n"` if current text is non-empty and doesn't end with `"\n"` (so appending to Inbox stays tidy).
  - Creates blob, commits `Update <path>`, and updates ref (throws `"conflict"` if `updateRef` returns `false`).
- **`moveOrRenamePage({ from, newParent, newName })`:**
  - Validates `from` exists and destination doesn't clash (excluding `from` itself for case-only rename) and isn't inside `from` itself (`"invalid-path"`).
  - Moves `${from}.md` and every file under `${from}/...` (including sub-pages and binary `.assets/` — reusing existing Git blob SHAs for binary assets with zero re-upload!).
  - Rewrites `[[Page links]]` across all other `.md` pages using `remapPageLinks` (updating any changed `.md` blobs in the same atomic commit) and updates `.notes-editor/favorites.json` via `remapFavoritesInside` if present.
  - Commits atomically in a single commit and calls `updateRef`.
- **`trashPage(pagePath)`:**
  - Validates `pagePath` exists.
  - Moves `${pagePath}.md` and everything under `${pagePath}/...` into `.trash/${trashId}/...` (reusing existing Git blob SHAs!), writes `.trash/${trashId}/.item.json` with `{ title, originalPath: pagePath, deletedAt, subPageCount }` matching `src/core/trash.ts`, updates `.notes-editor/favorites.json` via `forgetFavoritesInside` if present, removes the original paths (`sha: null`), and commits atomically!

### 2. MCP Streamable HTTP JSON-RPC 2.0 handler (`mcp-server/mcp-handler.ts`)
Pure TypeScript using standard Web `Request` / `Response` (works identically in Cloudflare Workers, Node 20+, and Vitest!). `tests/mcp-server-core.test.ts` relies on these exact exports:
```ts
export const MCP_PROTOCOL_VERSION = "2025-03-26";

export type AccessMode = "read-only" | "read-write";

export interface McpAuthConfig {
  /** Bearer token granting read+write access. */
  readWriteToken?: string;
  /** Optional Bearer token granting read-only access. */
  readOnlyToken?: string;
  /** Optional custom async token verifier (used by OAuth 2.1 in Task 063). */
  verifyBearer?: (token: string) => Promise<AccessMode | null>;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: readonly McpToolDefinition[];

export function constantTimeEqual(a: string, b: string): boolean;

export function createMcpHandler(opts: {
  backend: GitHubNotesBackend;
  auth: McpAuthConfig;
  serverName?: string;
  serverVersion?: string;
}): (request: Request) => Promise<Response>;
```
Exact rules:
- **Auth:**
  - Extract `Authorization: Bearer <token>`.
  - Validate with `constantTimeEqual` against `readWriteToken` → `"read-write"`, `readOnlyToken` → `"read-only"`, or `verifyBearer(token)`.
  - Missing or invalid token → `HTTP 401 Unauthorized` with `WWW-Authenticate: Bearer` and JSON error body.
  - Only `POST` is accepted on `/mcp` (return `405 Method Not Allowed` for other methods, and handle `OPTIONS` CORS preflight cleanly if needed).
- **MCP JSON-RPC 2.0 methods:**
  - `initialize`: returns `{ protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name, version } }`.
  - `notifications/initialized`: returns `202 Accepted` (empty body).
  - `ping`: returns `{}`.
  - `tools/list`: returns all 8 tools for `"read-write"` mode, and **only the 4 read-only tools** (`list_pages`, `search_notes`, `read_page`, `list_favorites`) for `"read-only"` mode!
  - `tools/call`:
    - If a `"read-only"` token tries to invoke a write tool (`create_page`, `edit_page`, `move_or_rename_page`, `trash_page`), return a JSON-RPC tool result with `{ isError: true, content: [{ type: "text", text: "Read-only token cannot modify notes." }] }` (never execute the write!).
    - On success, return `{ content: [{ type: "text", text: JSON.stringify(result, null, 2) }] }`.
    - On `NotesBackendError`, return `{ isError: true, content: [{ type: "text", text: `${err.code}: ${err.message}` }] }` (never leak internal tokens!).
  - Unknown method → JSON-RPC error `-32601` (`Method not found`); malformed JSON → `-32700` (`Parse error`).

## Screenshots
None (headless remote MCP server core — zero UI changes).

## Tests
- `tests/mcp-server-core.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Cloudflare Worker `worker.ts`, `wrangler.toml`, OAuth 2.1 flow for Claude.ai web/mobile, and `NOTES-FORMAT.md` (that is Task 063).
- Any changes to `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`.

## Done when
- [x] `mcp-server/notes-backend.ts` implements all 8 GitHub-backed tools with strict path sandboxing, `expectedSha` conflict checks, `[[Page link]]` rewriting on move/rename, and `.trash/` safety on delete.
- [x] `mcp-server/mcp-handler.ts` implements MCP Streamable HTTP JSON-RPC 2.0 with constant-time Bearer auth (`read-only` and `read-write` enforcement).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass with zero changes to `src/` or `src-tauri/`.
- [x] Pull request opened with the description from `AGENTS.md`.
