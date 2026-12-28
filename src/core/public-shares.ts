import type { FileSystem } from "./fs";
import { findPageLinks } from "./page-links";
import { isSameOrInside, remapPath } from "./page-paths";
import type { TreeNode } from "./pages";
import { isValidShareId } from "./web-links";
import { markdownToFormatted } from "../editor/copy-formatted";
import { findTables, type MarkdownTable } from "../editor/tables";
import { findToggles } from "../editor/toggles";

export const PUBLIC_SHARES_PATH = ".notes-editor/shares.json";
export const MAX_PUBLIC_SHARE_BYTES = 512 * 1024; // 512 KiB

export interface PublicShareRecord {
  id: string;
  editToken: string;
  updatedAt: string;
}

export interface PublicSharesData {
  version: 1;
  webUrl?: string;
  shares: Record<string, PublicShareRecord>;
}

/**
 * Validates and normalizes a deployed web app URL for syncing in `.notes-editor/shares.json`.
 * Allows `https:` for any host and `http:` only for `localhost` or `127.0.0.1`.
 * Strips query strings, hash fragments, and trailing slashes; rejects credentials.
 */
export function normalizeWebAppUrl(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.username || url.password) {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (!host) return null;

  if (url.protocol === "https:") {
    // Allowed for any host
  } else if (
    url.protocol === "http:" &&
    (host === "localhost" || host === "127.0.0.1")
  ) {
    // Allowed only for local development hosts
  } else {
    return null;
  }

  const cleanPath = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${cleanPath}`;
}

/**
 * Resolves the active web app base URL:
 * - On Web: uses the live browser `currentHref`.
 * - On Desktop/Android: prefers synced `.notes-editor/shares.json` `webUrl`,
 *   falling back to optional build-time `defaultWebUrl`.
 */
export function resolveEffectiveWebUrl(params: {
  isWeb: boolean;
  currentHref?: string | null;
  syncedWebUrl?: string | null;
  defaultWebUrl?: string | null;
}): string | null {
  if (params.isWeb) {
    return normalizeWebAppUrl(params.currentHref);
  }
  return (
    normalizeWebAppUrl(params.syncedWebUrl) ??
    normalizeWebAppUrl(params.defaultWebUrl)
  );
}

function buildSharesData(
  shares: Record<string, PublicShareRecord>,
  webUrl?: string,
): PublicSharesData {
  const cleanWebUrl = normalizeWebAppUrl(webUrl);
  return cleanWebUrl
    ? { version: 1, webUrl: cleanWebUrl, shares }
    : { version: 1, shares };
}

export interface PublicShareSnapshot {
  id: string;
  title: string;
  icon: string | null;
  markdown: string;
  updatedAt: string;
}

function isValidRecord(raw: unknown): raw is PublicShareRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    isValidShareId(obj.id) &&
    typeof obj.editToken === "string" &&
    obj.editToken.trim().length > 0 &&
    typeof obj.updatedAt === "string" &&
    obj.updatedAt.trim().length > 0
  );
}

export function emptyPublicShares(): PublicSharesData {
  return { version: 1, shares: {} };
}

/** Never throws: missing, empty, or malformed JSON returns `emptyPublicShares()`. */
export function parsePublicShares(raw: string | null): PublicSharesData {
  if (raw === null || raw === "") {
    return emptyPublicShares();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyPublicShares();
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return emptyPublicShares();
  }

  const obj = parsed as Record<string, unknown>;
  const shares: Record<string, PublicShareRecord> = {};

  if (
    typeof obj.shares === "object" &&
    obj.shares !== null &&
    !Array.isArray(obj.shares)
  ) {
    for (const [path, rec] of Object.entries(
      obj.shares as Record<string, unknown>,
    )) {
      if (typeof path !== "string" || path.trim().length === 0) continue;
      if (!isValidRecord(rec)) continue;
      shares[path] = {
        id: rec.id,
        editToken: rec.editToken.trim(),
        updatedAt: rec.updatedAt.trim(),
      };
    }
  }

  const webUrl =
    typeof obj.webUrl === "string"
      ? normalizeWebAppUrl(obj.webUrl) ?? undefined
      : undefined;

  return buildSharesData(shares, webUrl);
}

/** Deterministic serialization with sorted keys and trailing newline for clean sync diffs. */
export function serializePublicShares(data: PublicSharesData): string {
  const sorted: Record<string, PublicShareRecord> = {};
  for (const key of Object.keys(data.shares).sort()) {
    const rec = data.shares[key];
    if (key.trim().length > 0 && isValidRecord(rec)) {
      sorted[key] = {
        id: rec.id,
        editToken: rec.editToken.trim(),
        updatedAt: rec.updatedAt.trim(),
      };
    }
  }
  const cleanWebUrl = normalizeWebAppUrl(data.webUrl);
  const out: Record<string, unknown> = { version: 1 };
  if (cleanWebUrl) {
    out.webUrl = cleanWebUrl;
  }
  out.shares = sorted;
  return JSON.stringify(out, null, 2) + "\n";
}

/** Immutable setter for the synced deployed web app URL (`null` clears it). */
export function setPublicSharesWebUrl(
  data: PublicSharesData,
  rawUrl: string | null,
): PublicSharesData {
  const clean = normalizeWebAppUrl(rawUrl);
  return buildSharesData({ ...data.shares }, clean ?? undefined);
}

export function getPublicShare(
  data: PublicSharesData,
  path: string,
): PublicShareRecord | null {
  const rec = data.shares[path];
  return rec && isValidRecord(rec) ? rec : null;
}

/** Immutable setter; `null` removes the entry for `path`. */
export function setPublicShare(
  data: PublicSharesData,
  path: string,
  record: PublicShareRecord | null,
): PublicSharesData {
  const next: Record<string, PublicShareRecord> = { ...data.shares };
  if (path.trim().length === 0) {
    return buildSharesData(next, data.webUrl);
  }
  if (record === null || !isValidRecord(record)) {
    delete next[path];
  } else {
    next[path] = {
      id: record.id,
      editToken: record.editToken.trim(),
      updatedAt: record.updatedAt.trim(),
    };
  }
  return buildSharesData(next, data.webUrl);
}

/** Remaps `from` and every descendant `from/*` to `to`. */
export function remapPublicSharesInside(
  data: PublicSharesData,
  from: string,
  to: string,
): PublicSharesData {
  const next: Record<string, PublicShareRecord> = {};
  for (const [p, rec] of Object.entries(data.shares)) {
    next[remapPath(p, from, to)] = rec;
  }
  return buildSharesData(next, data.webUrl);
}

/** Drops `ancestor` and every descendant `ancestor/*`. */
export function forgetPublicSharesInside(
  data: PublicSharesData,
  ancestor: string,
): PublicSharesData {
  const next: Record<string, PublicShareRecord> = {};
  for (const [p, rec] of Object.entries(data.shares)) {
    if (!isSameOrInside(p, ancestor)) {
      next[p] = rec;
    }
  }
  return buildSharesData(next, data.webUrl);
}

function collectTreePaths(nodes: TreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectTreePaths(node.children, out);
    }
  }
}

/** Removes share entries whose page paths no longer exist in `tree`. */
export function prunePublicSharesToTree(
  data: PublicSharesData,
  tree: TreeNode[],
): PublicSharesData {
  const valid = new Set<string>();
  collectTreePaths(tree, valid);
  const next: Record<string, PublicShareRecord> = {};
  for (const [p, rec] of Object.entries(data.shares)) {
    if (valid.has(p)) {
      next[p] = rec;
    }
  }
  return buildSharesData(next, data.webUrl);
}

export class PublicSharesStore {
  private readonly fs: FileSystem;
  private readonly file: string;

  constructor(fs: FileSystem, file: string = PUBLIC_SHARES_PATH) {
    this.fs = fs;
    this.file = file;
  }

  async load(): Promise<PublicSharesData> {
    try {
      if ((await this.fs.exists(this.file)) !== "file") {
        return emptyPublicShares();
      }
      const text = await this.fs.readText(this.file);
      return parsePublicShares(text);
    } catch {
      return emptyPublicShares();
    }
  }

  async save(data: PublicSharesData): Promise<void> {
    await this.fs.writeText(this.file, serializePublicShares(data));
  }
}

function shareEndpoint(baseUrl: string | undefined, suffix: string): string {
  if (!baseUrl) return suffix;
  return `${baseUrl.replace(/\/+$/, "")}${suffix}`;
}

async function readApiError(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown } | null;
    if (typeof body?.error === "string" && body.error.trim().length > 0) {
      return body.error.trim();
    }
  } catch {
    // Ignore non-JSON body
  }
  return `${fallback} (HTTP ${response.status})`;
}

export async function createPublicShare(
  params: {
    baseUrl?: string;
    title: string;
    icon: string | null;
    markdown: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ id: string; editToken: string; updatedAt: string }> {
  let response: Response;
  try {
    response = await fetchImpl(shareEndpoint(params.baseUrl, "/api/share"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: params.title,
        icon: params.icon,
        markdown: params.markdown,
      }),
    });
  } catch {
    throw new Error("Couldn't reach the sharing service. Check your connection.");
  }

  if (!response.ok) {
    throw new Error(
      await readApiError(response, "Couldn't create public link"),
    );
  }

  const body = (await response.json()) as {
    id?: unknown;
    editToken?: unknown;
    updatedAt?: unknown;
  };
  if (
    typeof body.id !== "string" ||
    !isValidShareId(body.id) ||
    typeof body.editToken !== "string" ||
    body.editToken.trim().length === 0 ||
    typeof body.updatedAt !== "string" ||
    body.updatedAt.trim().length === 0
  ) {
    throw new Error("Sharing service returned an invalid response.");
  }

  return {
    id: body.id,
    editToken: body.editToken.trim(),
    updatedAt: body.updatedAt.trim(),
  };
}

export async function updatePublicShare(
  params: {
    baseUrl?: string;
    id: string;
    editToken: string;
    title: string;
    icon: string | null;
    markdown: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ updatedAt: string }> {
  let response: Response;
  try {
    response = await fetchImpl(
      shareEndpoint(
        params.baseUrl,
        `/api/share/${encodeURIComponent(params.id)}`,
      ),
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.editToken}`,
        },
        body: JSON.stringify({
          title: params.title,
          icon: params.icon,
          markdown: params.markdown,
        }),
      },
    );
  } catch {
    throw new Error("Couldn't reach the sharing service. Check your connection.");
  }

  if (!response.ok) {
    throw new Error(
      await readApiError(response, "Couldn't update public link"),
    );
  }

  const body = (await response.json()) as { updatedAt?: unknown };
  if (typeof body.updatedAt !== "string" || body.updatedAt.trim().length === 0) {
    throw new Error("Sharing service returned an invalid response.");
  }
  return { updatedAt: body.updatedAt.trim() };
}

export async function deletePublicShare(
  params: {
    baseUrl?: string;
    id: string;
    editToken: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(
      shareEndpoint(
        params.baseUrl,
        `/api/share/${encodeURIComponent(params.id)}`,
      ),
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${params.editToken}`,
        },
      },
    );
  } catch {
    throw new Error("Couldn't reach the sharing service. Check your connection.");
  }

  if (!response.ok) {
    throw new Error(
      await readApiError(response, "Couldn't turn off public link"),
    );
  }
}

export async function fetchPublicShare(
  params: {
    baseUrl?: string;
    id: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<PublicShareSnapshot | null> {
  if (!isValidShareId(params.id)) {
    return null;
  }

  let response: Response;
  try {
    response = await fetchImpl(
      shareEndpoint(
        params.baseUrl,
        `/api/share/${encodeURIComponent(params.id)}`,
      ),
      { method: "GET" },
    );
  } catch {
    throw new Error("Couldn't load this public note. Check your connection.");
  }

  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(
      await readApiError(response, "Couldn't load this public note"),
    );
  }

  const body = (await response.json()) as {
    id?: unknown;
    title?: unknown;
    icon?: unknown;
    markdown?: unknown;
    updatedAt?: unknown;
  };
  if (
    typeof body.id !== "string" ||
    typeof body.title !== "string" ||
    typeof body.markdown !== "string" ||
    typeof body.updatedAt !== "string"
  ) {
    throw new Error("Public note response was malformed.");
  }

  return {
    id: body.id,
    title: body.title,
    icon: typeof body.icon === "string" && body.icon.trim() ? body.icon : null,
    markdown: body.markdown,
    updatedAt: body.updatedAt,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderCellText(cell: string): string {
  const links = findPageLinks(cell);
  if (links.length === 0) {
    return escapeHtml(cell);
  }
  let out = "";
  let pos = 0;
  for (const link of links) {
    if (link.from > pos) {
      out += escapeHtml(cell.slice(pos, link.from));
    }
    out += escapeHtml(link.displayText);
    pos = link.to;
  }
  if (pos < cell.length) {
    out += escapeHtml(cell.slice(pos));
  }
  return out;
}

function renderMarkdownTableHtml(table: MarkdownTable): string {
  const colCount = table.headers.length;
  const alignAttr = (idx: number): string => {
    const a = table.alignments[idx];
    return a ? ` style="text-align:${a}"` : "";
  };

  const theadCells = table.headers
    .map((h, i) => `<th${alignAttr(i)}>${renderCellText(h)}</th>`)
    .join("");
  const bodyRows = table.rows
    .map((row) => {
      const cells: string[] = [];
      for (let i = 0; i < colCount; i++) {
        cells.push(`<td${alignAttr(i)}>${renderCellText(row[i] ?? "")}</td>`);
      }
      return `<tr>${cells.join("")}</tr>`;
    })
    .join("");

  return `<div class="public-table-wrap"><table><thead><tr>${theadCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
}

function renderMarkdownChunkWithTables(chunk: string): string {
  if (chunk.trim() === "") return "";
  const tables = findTables(chunk);
  if (tables.length === 0) {
    return decoratePublicLinks(markdownToFormatted(chunk).html);
  }

  const parts: string[] = [];
  let cursor = 0;
  for (const table of tables) {
    if (table.from > cursor) {
      const before = chunk.slice(cursor, table.from);
      const html = decoratePublicLinks(markdownToFormatted(before).html);
      if (html) parts.push(html);
    }
    parts.push(renderMarkdownTableHtml(table));
    cursor = table.to;
  }
  if (cursor < chunk.length) {
    const after = chunk.slice(cursor);
    const html = decoratePublicLinks(markdownToFormatted(after).html);
    if (html) parts.push(html);
  }
  return parts.join("\n");
}

function decoratePublicLinks(html: string): string {
  return html.replace(
    /<a href="/g,
    '<a target="_blank" rel="noopener noreferrer" href="',
  );
}

function renderDocumentWithTogglesAndTables(doc: string): string {
  if (doc.trim() === "") return "";
  const topToggles = findToggles(doc).filter((t) => t.depth === 0);
  if (topToggles.length === 0) {
    return renderMarkdownChunkWithTables(doc);
  }

  const lines = doc.split("\n");
  const parts: string[] = [];
  let cursorLine = 1; // 1-based line number

  for (const toggle of topToggles) {
    if (toggle.detailsLine > cursorLine) {
      const before = lines
        .slice(cursorLine - 1, toggle.detailsLine - 1)
        .join("\n");
      const beforeHtml = renderMarkdownChunkWithTables(before);
      if (beforeHtml) parts.push(beforeHtml);
    }

    const summaryText = renderCellText(toggle.title.trim() || "Toggle");
    const innerLines = lines.slice(toggle.summaryLine, toggle.closeLine - 1);
    const innerHtml =
      innerLines.length > 0
        ? renderDocumentWithTogglesAndTables(innerLines.join("\n"))
        : "";
    const openAttr = toggle.defaultOpen ? " open" : "";
    parts.push(
      `<details class="public-toggle"${openAttr}><summary>${summaryText}</summary><div class="public-toggle-body">${innerHtml}</div></details>`,
    );

    cursorLine = toggle.closeLine + 1;
  }

  if (cursorLine <= lines.length) {
    const after = lines.slice(cursorLine - 1).join("\n");
    const afterHtml = renderMarkdownChunkWithTables(after);
    if (afterHtml) parts.push(afterHtml);
  }

  return parts.join("\n");
}

/**
 * Renders read-only Markdown into XSS-safe HTML (headings, checklists, links,
 * tables, `<details>` toggles, and `[[Private/Path|Label]]` stripped to display text).
 */
export function renderPublicMarkdownHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  if (normalized.trim() === "") return "";
  return renderDocumentWithTogglesAndTables(normalized);
}
