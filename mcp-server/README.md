# Notes Editor Remote MCP Server (Cloudflare Workers)

> **Privacy warning:** Connecting any AI assistant to your notes sends the contents of pages it reads or searches to that AI provider. Always use a **dedicated fine-grained GitHub token** scoped strictly to your notes repository, consider starting with a **read-only token** (`MCP_RO_TOKEN`), and **never store passwords, recovery codes, or sensitive secrets inside your notes**.

This directory deploys a lightweight, zero-dependency Remote MCP server on Cloudflare Workers' free tier. It supports:
- **Bearer token auth** (`MCP_RW_TOKEN` for read+write, `MCP_RO_TOKEN` for read-only) for CLI/desktop MCP clients (Antigravity, Claude Code, Gemini CLI).
- **Stateless OAuth 2.1 + PKCE** (`OAUTH_PASSPHRASE` + `OAUTH_SIGNING_SECRET`) for **Claude.ai web & mobile Custom Connectors** (no KV namespace required).

## 1. Deploy to Cloudflare Workers

1. Edit `mcp-server/wrangler.toml` and set your GitHub username, notes repository name, and branch under `[vars]`:
   ```toml
   [vars]
   GITHUB_OWNER = "your-github-username"
   GITHUB_REPO = "your-notes-repo"
   GITHUB_BRANCH = "main"
   ```
2. Sign in to Cloudflare from `mcp-server/`:
   ```bash
   cd mcp-server
   npx wrangler login
   ```
3. Set your secrets (stored encrypted in Cloudflare, never committed to git):
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put MCP_RW_TOKEN
   # Optional read-only token:
   npx wrangler secret put MCP_RO_TOKEN
   # Optional OAuth 2.1 + PKCE (for Claude.ai web & mobile):
   npx wrangler secret put OAUTH_PASSPHRASE
   npx wrangler secret put OAUTH_SIGNING_SECRET
   ```
   - `GITHUB_TOKEN`: Create a **fine-grained** GitHub Personal Access Token at https://github.com/settings/personal-access-tokens/new restricted to **only** your notes repository with `Contents: Read and write` (or `Read-only` if you only want read access).
   - Generate strong random values for `MCP_RW_TOKEN`, `MCP_RO_TOKEN`, and `OAUTH_SIGNING_SECRET` (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - **Windows PowerShell note:** Pasting into Wrangler's interactive `? Enter a secret value:` prompt can corrupt secrets on Windows. Pipe exact bytes instead:
     ```powershell
     node -e "process.stdout.write('YOUR_SECRET_VALUE')" | npx.cmd wrangler secret put GITHUB_TOKEN
     ```
4. Deploy (pass `--var` so your real repo name is never committed to `wrangler.toml`):
   ```powershell
   npx.cmd wrangler deploy --var GITHUB_OWNER:your-github-username --var GITHUB_REPO:your-notes-repo --var GITHUB_BRANCH:main
   ```
   Verify the worker is live by opening `https://<your-worker>.workers.dev/health` — it should return `{"ok":true,"service":"notes-editor-mcp"}`.

## 2. Connect AI Clients

### Antigravity / Claude Code / Gemini CLI (Bearer Token)

Add a remote Streamable HTTP MCP server pointing to `https://<your-worker>.workers.dev/mcp`:

```json
{
  "mcpServers": {
    "notes-editor": {
      "url": "https://<your-worker>.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_RW_TOKEN_OR_MCP_RO_TOKEN"
      }
    }
  }
}
```

- Using `MCP_RO_TOKEN` restricts `tools/list` to the 4 read-only tools (`list_pages`, `search_notes`, `read_page`, `list_favorites`) and rejects any write attempt.
- Using `MCP_RW_TOKEN` enables all 8 tools (`list_pages`, `search_notes`, `read_page`, `list_favorites`, `create_page`, `edit_page`, `move_or_rename_page`, `trash_page`).

### Claude.ai Web & Mobile (OAuth 2.1 + PKCE Custom Connector)

1. Ensure `OAUTH_PASSPHRASE` (and `OAUTH_SIGNING_SECRET`) are set via `wrangler secret put`.
2. In Claude.ai → **Settings → Connectors → Add custom connector**, enter:
   - **URL:** `https://<your-worker>.workers.dev/mcp`
3. Click **Connect**. Claude.ai automatically discovers `/.well-known/oauth-protected-resource`, registers via `/oauth/register`, and opens your Worker's `/oauth/authorize` consent page.
4. Enter your `OAUTH_PASSPHRASE`, choose **Read and write** or **Read-only**, and approve.

## Available Tools

| Tool | Access | Description |
| --- | --- | --- |
| `list_pages` | Read-only | List the nested page tree (optionally under a folder) |
| `search_notes` | Read-only | Accent-insensitive full-text search with clean snippets |
| `read_page` | Read-only | Read Markdown content, Git blob SHA, sub-pages, and backlinks |
| `list_favorites` | Read-only | List existing favorited page paths |
| `create_page` | Read-write | Create a new page at root or under a parent page |
| `edit_page` | Read-write | Replace or append content (with optional `expectedSha` conflict guard) |
| `move_or_rename_page` | Read-write | Move/rename a page + sub-pages + `.assets/`, rewriting `[[Page links]]` and favorites atomically |
| `trash_page` | Read-write | Soft-delete a page into `.trash/<id>/` (never permanently deletes) |
