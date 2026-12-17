import { GitHubNotesBackend, NotesBackendError } from "./notes-backend";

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

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_pages",
    description:
      "List the nested tree of markdown pages in the notes repository, optionally scoped to a folder.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        folder: {
          type: "string",
          description: "Optional folder/page path to list children of.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_notes",
    description:
      "Search notes by title and content (accent-insensitive) and return matching paths with clean snippets.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query text.",
        },
        limit: {
          type: "number",
          description: "Maximum number of hits to return (default 20).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "read_page",
    description:
      "Read a markdown page's content, Git blob SHA, direct sub-pages, and backlinks.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Page path without .md extension (e.g. 'Work/Plan').",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "list_favorites",
    description: "List the user's favorited page paths that currently exist.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "create_page",
    description:
      "Create a new markdown page at root or under a parent page path.",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        parent: {
          type: "string",
          description: "Optional parent page path.",
        },
        name: {
          type: "string",
          description: "Title/name of the new page.",
        },
        content: {
          type: "string",
          description: "Optional initial markdown content.",
        },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "edit_page",
    description:
      "Replace or append content on an existing markdown page, with optional expectedSha conflict protection.",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Page path to edit.",
        },
        mode: {
          type: "string",
          enum: ["replace", "append"],
          description: "Whether to replace the full page or append to the end.",
        },
        content: {
          type: "string",
          description: "Markdown text to write or append.",
        },
        expectedSha: {
          type: "string",
          description:
            "Optional blob SHA from read_page to guard against concurrent edits.",
        },
      },
      required: ["path", "mode", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "move_or_rename_page",
    description:
      "Move or rename a page (along with its sub-pages and assets), rewriting [[Page links]] and favorites atomically.",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description: "Current page path.",
        },
        newParent: {
          type: "string",
          description: "Optional new parent path (empty string for root).",
        },
        newName: {
          type: "string",
          description: "Optional new page name.",
        },
      },
      required: ["from"],
      additionalProperties: false,
    },
  },
  {
    name: "trash_page",
    description:
      "Move a page and its sub-pages into .trash/ (never permanently deletes).",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Page path to move to trash.",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
] as const;

const textEncoder = new TextEncoder();

export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < bytesA.length ? bytesA[i] : 0;
    const bb = i < bytesB.length ? bytesB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function jsonRpcSuccess(id: string | number | null, result: unknown): Response {
  return jsonResponse({ jsonrpc: "2.0", id, result }, 200);
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200,
): Response {
  return jsonResponse({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

async function authenticate(
  request: Request,
  auth: McpAuthConfig,
): Promise<AccessMode | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  if (
    auth.readWriteToken &&
    auth.readWriteToken.length > 0 &&
    constantTimeEqual(token, auth.readWriteToken)
  ) {
    return "read-write";
  }

  if (
    auth.readOnlyToken &&
    auth.readOnlyToken.length > 0 &&
    constantTimeEqual(token, auth.readOnlyToken)
  ) {
    return "read-only";
  }

  if (auth.verifyBearer) {
    return auth.verifyBearer(token);
  }

  return null;
}

function asObject(val: unknown): Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

export function createMcpHandler(opts: {
  backend: GitHubNotesBackend;
  auth: McpAuthConfig;
  serverName?: string;
  serverVersion?: string;
}): (request: Request) => Promise<Response> {
  const {
    backend,
    auth,
    serverName = "notes-editor-mcp",
    serverVersion = "0.1.0",
  } = opts;

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers":
            "Authorization, Content-Type, Accept, Mcp-Session-Id",
        },
      });
    }

    if (request.method !== "POST") {
      return jsonResponse(
        { error: "method_not_allowed", message: "Use POST for MCP requests." },
        405,
        { Allow: "POST, OPTIONS" },
      );
    }

    const accessMode = await authenticate(request, auth);
    if (!accessMode) {
      return jsonResponse(
        { error: "unauthorized", message: "Valid Bearer token required." },
        401,
        { "WWW-Authenticate": "Bearer" },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonRpcError(null, -32700, "Parse error", 400);
    }

    if (
      typeof rawBody !== "object" ||
      rawBody === null ||
      Array.isArray(rawBody)
    ) {
      return jsonRpcError(null, -32600, "Invalid Request", 400);
    }

    const req = rawBody as Record<string, unknown>;
    const id =
      typeof req.id === "string" || typeof req.id === "number" ? req.id : null;
    const method = typeof req.method === "string" ? req.method : "";
    const params = asObject(req.params);

    if (!method) {
      return jsonRpcError(id, -32600, "Invalid Request", 400);
    }

    if (method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }

    if (method === "initialize") {
      return jsonRpcSuccess(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: {
          name: serverName,
          version: serverVersion,
        },
      });
    }

    if (method === "ping") {
      return jsonRpcSuccess(id, {});
    }

    if (method === "tools/list") {
      const visibleTools =
        accessMode === "read-write"
          ? MCP_TOOLS
          : MCP_TOOLS.filter((t) => t.readOnly);
      return jsonRpcSuccess(id, {
        tools: visibleTools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });
    }

    if (method === "tools/call") {
      const toolName = typeof params.name === "string" ? params.name : "";
      const args = asObject(params.arguments);
      const tool = MCP_TOOLS.find((t) => t.name === toolName);

      if (!tool) {
        return jsonRpcSuccess(id, {
          isError: true,
          content: [{ type: "text", text: `Unknown tool: ${toolName}` }],
        });
      }

      if (!tool.readOnly && accessMode !== "read-write") {
        return jsonRpcSuccess(id, {
          isError: true,
          content: [
            { type: "text", text: "Read-only token cannot modify notes." },
          ],
        });
      }

      try {
        let result: unknown;
        switch (toolName) {
          case "list_pages":
            result = await backend.listPages(
              typeof args.folder === "string" ? args.folder : undefined,
            );
            break;
          case "search_notes":
            result = await backend.searchNotes(
              typeof args.query === "string" ? args.query : "",
              typeof args.limit === "number" ? args.limit : undefined,
            );
            break;
          case "read_page":
            result = await backend.readPage(
              typeof args.path === "string" ? args.path : "",
            );
            break;
          case "list_favorites":
            result = await backend.listFavorites();
            break;
          case "create_page":
            result = await backend.createPage({
              parent: typeof args.parent === "string" ? args.parent : undefined,
              name: typeof args.name === "string" ? args.name : "",
              content:
                typeof args.content === "string" ? args.content : undefined,
            });
            break;
          case "edit_page":
            result = await backend.editPage({
              path: typeof args.path === "string" ? args.path : "",
              mode: args.mode === "append" ? "append" : "replace",
              content: typeof args.content === "string" ? args.content : "",
              expectedSha:
                typeof args.expectedSha === "string"
                  ? args.expectedSha
                  : undefined,
            });
            break;
          case "move_or_rename_page":
            result = await backend.moveOrRenamePage({
              from: typeof args.from === "string" ? args.from : "",
              newParent:
                typeof args.newParent === "string" ? args.newParent : undefined,
              newName:
                typeof args.newName === "string" ? args.newName : undefined,
            });
            break;
          case "trash_page":
            result = await backend.trashPage(
              typeof args.path === "string" ? args.path : "",
            );
            break;
        }

        return jsonRpcSuccess(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        });
      } catch (err: unknown) {
        if (err instanceof NotesBackendError) {
          return jsonRpcSuccess(id, {
            isError: true,
            content: [{ type: "text", text: `${err.code}: ${err.message}` }],
          });
        }
        return jsonRpcSuccess(id, {
          isError: true,
          content: [{ type: "text", text: "Internal server error." }],
        });
      }
    }

    return jsonRpcError(id, -32601, `Method not found: ${method}`);
  };
}
