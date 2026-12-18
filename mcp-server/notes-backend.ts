import {
  FAVORITES_PATH,
  forgetFavoritesInside,
  parseFavorites,
  remapFavoritesInside,
  serializeFavorites,
} from "../src/core/favorites";
import { cleanPageName, compareNatural, findClash } from "../src/core/names";
import { findPageLinks, remapPageLinks } from "../src/core/page-links";
import { isSameOrInside } from "../src/core/page-paths";
import { splitPath } from "../src/core/pages";
import { cleanSnippet, searchPages, type PageText } from "../src/core/search";
import { isPagePath, type ShaMap } from "../src/core/sync-plan";
import { RemoteError, type Remote, type TreeChange } from "../src/core/sync-run";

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

export type NotesBackendErrorCode =
  | "invalid-path"
  | "not-found"
  | "already-exists"
  | "conflict"
  | "remote-error";

export class NotesBackendError extends Error {
  readonly code: NotesBackendErrorCode;

  constructor(code: NotesBackendErrorCode, message: string) {
    super(message);
    this.name = "NotesBackendError";
    this.code = code;
  }
}

export function validateNotePath(rawPath: string): string {
  if (typeof rawPath !== "string") {
    throw new NotesBackendError("invalid-path", "Note path must be a string.");
  }

  let normalized = rawPath.trim().replace(/\\/g, "/");
  normalized = normalized.replace(/^\/+|\/+$/g, "");
  if (normalized.toLowerCase().endsWith(".md")) {
    normalized = normalized.slice(0, -3);
  }
  normalized = normalized.replace(/^\/+|\/+$/g, "");

  if (!normalized) {
    throw new NotesBackendError("invalid-path", "Note path cannot be empty.");
  }

  const rawSegments = normalized.split("/");
  const cleanedSegments: string[] = [];

  for (const rawSeg of rawSegments) {
    const seg = rawSeg.trim();
    if (!seg || seg === "." || seg === "..") {
      throw new NotesBackendError(
        "invalid-path",
        `Invalid path segment in "${rawPath}".`,
      );
    }
    if (seg.startsWith(".")) {
      throw new NotesBackendError(
        "invalid-path",
        `Hidden path segments are not allowed: "${seg}".`,
      );
    }
    const cleaned = cleanPageName(seg);
    if (!cleaned.ok) {
      throw new NotesBackendError(
        "invalid-path",
        `Invalid page name segment "${seg}".`,
      );
    }
    cleanedSegments.push(cleaned.name);
  }

  return cleanedSegments.join("/");
}

function buildPageTree(pagePaths: readonly string[]): PageTreeSummary[] {
  const byPath = new Map<string, PageTreeSummary>();
  const roots: PageTreeSummary[] = [];

  const ensureNode = (fullPath: string): PageTreeSummary => {
    const existing = byPath.get(fullPath);
    if (existing) return existing;

    const { parent, name } = splitPath(fullPath);
    const node: PageTreeSummary = { name, path: fullPath, children: [] };
    byPath.set(fullPath, node);

    if (parent === "") {
      roots.push(node);
    } else {
      const parentNode = ensureNode(parent);
      parentNode.children.push(node);
    }
    return node;
  };

  for (const p of pagePaths) {
    ensureNode(p);
  }

  const sortNodes = (nodes: PageTreeSummary[]) => {
    nodes.sort((a, b) => compareNatural(a.name, b.name));
    for (const n of nodes) {
      if (n.children.length > 0) {
        sortNodes(n.children);
      }
    }
  };

  sortNodes(roots);
  return roots;
}

function findNode(
  nodes: readonly PageTreeSummary[],
  targetPath: string,
): PageTreeSummary | null {
  for (const node of nodes) {
    if (node.path === targetPath) return node;
    if (
      targetPath.startsWith(`${node.path}/`) &&
      node.children.length > 0
    ) {
      const found = findNode(node.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

function siblingNamesIn(files: ShaMap, parentPath: string): string[] {
  const names: string[] = [];
  const prefix = parentPath ? `${parentPath}/` : "";
  for (const rel of Object.keys(files)) {
    if (!isPagePath(rel)) continue;
    const pagePath = rel.slice(0, -3);
    if (prefix) {
      if (!pagePath.startsWith(prefix)) continue;
      const rest = pagePath.slice(prefix.length);
      if (rest && !rest.includes("/")) {
        names.push(rest);
      }
    } else if (!pagePath.includes("/")) {
      names.push(pagePath);
    }
  }
  return names;
}

function wrapRemoteError(err: unknown): never {
  if (err instanceof NotesBackendError) {
    throw err;
  }
  if (err instanceof RemoteError) {
    throw new NotesBackendError("remote-error", err.message);
  }
  throw new NotesBackendError(
    "remote-error",
    err instanceof Error && err.message
      ? err.message
      : "GitHub remote operation failed.",
  );
}

export class GitHubNotesBackend {
  private readonly remote: Remote;
  private readonly now: () => Date;

  constructor(remote: Remote, now: () => Date = () => new Date()) {
    this.remote = remote;
    this.now = now;
  }

  private async readBlobs(
    shas: readonly string[],
  ): Promise<Record<string, string>> {
    const unique = Array.from(new Set(shas));
    if (unique.length === 0) return {};
    if (typeof this.remote.getBlobs === "function") {
      return await this.remote.getBlobs(unique);
    }
    const entries = await Promise.all(
      unique.map(
        async (sha): Promise<[string, string]> => [
          sha,
          await this.remote.getBlob(sha),
        ],
      ),
    );
    return Object.fromEntries(entries);
  }

  async listPages(folder?: string): Promise<PageTreeSummary[]> {
    const validatedFolder =
      folder !== undefined && folder.trim() !== ""
        ? validateNotePath(folder)
        : null;

    try {
      const head = await this.remote.getHead();
      if (!head) {
        if (validatedFolder !== null) {
          throw new NotesBackendError(
            "not-found",
            `Folder not found: ${validatedFolder}`,
          );
        }
        return [];
      }

      const files = await this.remote.getFiles(head.tree);
      const pagePaths = Object.keys(files)
        .filter(isPagePath)
        .map((p) => p.slice(0, -3));
      const tree = buildPageTree(pagePaths);

      if (validatedFolder === null) {
        return tree;
      }

      const node = findNode(tree, validatedFolder);
      if (!node) {
        throw new NotesBackendError(
          "not-found",
          `Folder not found: ${validatedFolder}`,
        );
      }
      return node.children;
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async searchNotes(query: string, limit = 20): Promise<SearchNoteHit[]> {
    if (!query || !query.trim() || limit <= 0) {
      return [];
    }

    try {
      const head = await this.remote.getHead();
      if (!head) return [];

      const files = await this.remote.getFiles(head.tree);
      const pageMdPaths = Object.keys(files)
        .filter(isPagePath)
        .sort((a, b) => compareNatural(a.slice(0, -3), b.slice(0, -3)));

      const blobs = await this.readBlobs(pageMdPaths.map((md) => files[md]));
      const pages: PageText[] = pageMdPaths.map((md) => ({
        path: md.slice(0, -3),
        text: blobs[files[md]] ?? "",
      }));

      const results = searchPages(pages, query).slice(0, limit);
      return results.map((r) => ({
        path: r.path,
        titleMatch: r.titleMatch,
        matchCount: r.matchCount,
        snippets: r.snippets.map((s) => {
          const cleaned = cleanSnippet(s);
          return { text: cleaned.text, line: cleaned.line };
        }),
      }));
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async readPage(pagePath: string): Promise<ReadPageResult> {
    const path = validateNotePath(pagePath);
    const targetMd = `${path}.md`;

    try {
      const head = await this.remote.getHead();
      if (!head) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      const files = await this.remote.getFiles(head.tree);
      const sha = files[targetMd];
      if (!sha) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      const targetFolded = path.normalize("NFC").toLowerCase();
      const otherMdPaths = Object.keys(files).filter(
        (rel) => isPagePath(rel) && rel !== targetMd,
      );

      const blobs = await this.readBlobs([
        sha,
        ...otherMdPaths.map((rel) => files[rel]),
      ]);
      const content = blobs[sha] ?? "";

      const childPrefix = `${path}/`;
      const subPages = Object.keys(files)
        .filter(isPagePath)
        .map((rel) => rel.slice(0, -3))
        .filter(
          (p) =>
            p.startsWith(childPrefix) && !p.slice(childPrefix.length).includes("/"),
        )
        .sort(compareNatural);

      const backlinks: string[] = [];
      for (const rel of otherMdPaths) {
        const text = blobs[files[rel]] ?? "";
        const links = findPageLinks(text);
        if (
          links.some(
            (l) => l.target.normalize("NFC").toLowerCase() === targetFolded,
          )
        ) {
          backlinks.push(rel.slice(0, -3));
        }
      }
      backlinks.sort(compareNatural);

      return { path, sha, content, subPages, backlinks };
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async listFavorites(): Promise<string[]> {
    try {
      const head = await this.remote.getHead();
      if (!head) return [];

      const files = await this.remote.getFiles(head.tree);
      const favSha = files[FAVORITES_PATH];
      if (!favSha) return [];

      const raw = await this.remote.getBlob(favSha);
      const data = parseFavorites(raw);
      return data.paths.filter((p) => files[`${p}.md`] !== undefined);
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async createPage(opts: {
    parent?: string;
    name: string;
    content?: string;
  }): Promise<WritePageResult> {
    const cleaned = cleanPageName(opts.name ?? "");
    if (!cleaned.ok) {
      throw new NotesBackendError(
        "invalid-path",
        `Invalid page name: "${opts.name ?? ""}".`,
      );
    }

    const parentPath =
      opts.parent !== undefined && opts.parent.trim() !== ""
        ? validateNotePath(opts.parent)
        : "";
    const fullPath = parentPath
      ? `${parentPath}/${cleaned.name}`
      : cleaned.name;
    const targetMd = `${fullPath}.md`;
    const content = opts.content ?? "";

    try {
      const head = await this.remote.getHead();
      if (!head) {
        await this.remote.createFirstFile(
          targetMd,
          content,
          `Create ${fullPath}`,
        );
        const newHead = await this.remote.getHead();
        if (!newHead) {
          throw new NotesBackendError(
            "remote-error",
            "Repository head missing after creating first file.",
          );
        }
        const newFiles = await this.remote.getFiles(newHead.tree);
        return {
          path: fullPath,
          sha: newFiles[targetMd] ?? "",
          commit: newHead.commit,
        };
      }

      const files = await this.remote.getFiles(head.tree);
      const siblings = siblingNamesIn(files, parentPath);
      const clash = findClash(cleaned.name, siblings);
      if (clash !== null) {
        throw new NotesBackendError(
          "already-exists",
          `A page named "${clash}" already exists in ${parentPath || "the root folder"}.`,
        );
      }

      const sha = await this.remote.createBlob(content);
      const newTree = await this.remote.createTree(head.tree, [
        { path: targetMd, sha },
      ]);
      const commit = await this.remote.createCommit(
        `Create ${fullPath}`,
        newTree,
        head.commit,
      );
      const updated = await this.remote.updateRef(commit, head.commit);
      if (!updated) {
        throw new NotesBackendError(
          "conflict",
          "The notes branch was updated concurrently. Please retry.",
        );
      }

      return { path: fullPath, sha, commit };
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async editPage(opts: {
    path: string;
    mode: "replace" | "append";
    content: string;
    expectedSha?: string;
  }): Promise<WritePageResult> {
    const path = validateNotePath(opts.path);
    const targetMd = `${path}.md`;

    try {
      const head = await this.remote.getHead();
      if (!head) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      const files = await this.remote.getFiles(head.tree);
      const currentSha = files[targetMd];
      if (!currentSha) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      if (
        opts.expectedSha !== undefined &&
        opts.expectedSha !== currentSha
      ) {
        throw new NotesBackendError(
          "conflict",
          `Page "${path}" changed since it was read. Re-read the page and retry.`,
        );
      }

      let nextContent: string;
      if (opts.mode === "append") {
        const currentText = await this.remote.getBlob(currentSha);
        if (currentText.length === 0) {
          nextContent = opts.content;
        } else if (currentText.endsWith("\n")) {
          nextContent = currentText + opts.content;
        } else {
          nextContent = `${currentText}\n${opts.content}`;
        }
      } else {
        nextContent = opts.content;
      }

      const sha = await this.remote.createBlob(nextContent);
      const newTree = await this.remote.createTree(head.tree, [
        { path: targetMd, sha },
      ]);
      const commit = await this.remote.createCommit(
        `Update ${path}`,
        newTree,
        head.commit,
      );
      const updated = await this.remote.updateRef(commit, head.commit);
      if (!updated) {
        throw new NotesBackendError(
          "conflict",
          "The notes branch was updated concurrently. Please retry.",
        );
      }

      return { path, sha, commit };
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async moveOrRenamePage(opts: {
    from: string;
    newParent?: string;
    newName?: string;
  }): Promise<MovePageResult> {
    const from = validateNotePath(opts.from);
    const { parent: oldParent, name: oldName } = splitPath(from);

    const targetParent =
      opts.newParent !== undefined
        ? opts.newParent.trim() === ""
          ? ""
          : validateNotePath(opts.newParent)
        : oldParent;

    let targetName = oldName;
    if (opts.newName !== undefined) {
      const cleaned = cleanPageName(opts.newName);
      if (!cleaned.ok) {
        throw new NotesBackendError(
          "invalid-path",
          `Invalid page name: "${opts.newName}".`,
        );
      }
      targetName = cleaned.name;
    }

    const to = targetParent ? `${targetParent}/${targetName}` : targetName;
    if (to !== from && isSameOrInside(to, from)) {
      throw new NotesBackendError(
        "invalid-path",
        `Cannot move "${from}" inside itself ("${to}").`,
      );
    }

    try {
      const head = await this.remote.getHead();
      if (!head) {
        throw new NotesBackendError("not-found", `Page not found: ${from}`);
      }

      const files = await this.remote.getFiles(head.tree);
      const fromMd = `${from}.md`;
      if (!files[fromMd]) {
        throw new NotesBackendError("not-found", `Page not found: ${from}`);
      }

      if (to === from) {
        return {
          from,
          to,
          movedCount: 0,
          linksUpdated: 0,
          commit: head.commit,
        };
      }

      const siblings = siblingNamesIn(files, targetParent);
      const selfName = targetParent === oldParent ? oldName : undefined;
      const clash = findClash(targetName, siblings, selfName);
      if (clash !== null) {
        throw new NotesBackendError(
          "already-exists",
          `A page named "${clash}" already exists in ${targetParent || "the root folder"}.`,
        );
      }

      const changes: TreeChange[] = [];
      const movedKeys = new Set<string>();
      const movedEntries: { oldKey: string; newKey: string; sha: string }[] =
        [];

      const fromPrefix = `${from}/`;
      for (const [key, sha] of Object.entries(files)) {
        if (key === fromMd) {
          movedKeys.add(key);
          movedEntries.push({ oldKey: key, newKey: `${to}.md`, sha });
        } else if (key.startsWith(fromPrefix)) {
          movedKeys.add(key);
          movedEntries.push({
            oldKey: key,
            newKey: `${to}/${key.slice(fromPrefix.length)}`,
            sha,
          });
        }
      }

      let linksUpdated = 0;
      let movedCount = 0;

      const otherMdPaths = Object.keys(files).filter(
        (key) => isPagePath(key) && !movedKeys.has(key),
      );
      const favSha = files[FAVORITES_PATH];
      const shasToRead: string[] = [];
      for (const entry of movedEntries) {
        if (isPagePath(entry.oldKey)) {
          shasToRead.push(entry.sha);
        }
      }
      for (const key of otherMdPaths) {
        shasToRead.push(files[key]);
      }
      if (favSha) {
        shasToRead.push(favSha);
      }
      const blobs = await this.readBlobs(shasToRead);

      for (const entry of movedEntries) {
        if (isPagePath(entry.oldKey)) {
          movedCount += 1;
          const text = blobs[entry.sha] ?? "";
          const rewritten = remapPageLinks(text, from, to);
          let nextSha = entry.sha;
          if (rewritten !== text) {
            nextSha = await this.remote.createBlob(rewritten);
            linksUpdated += 1;
          }
          changes.push({ path: entry.oldKey, sha: null });
          changes.push({ path: entry.newKey, sha: nextSha });
        } else {
          // Reuse existing Git blob SHA directly for binary .assets/ and other files
          changes.push({ path: entry.oldKey, sha: null });
          changes.push({ path: entry.newKey, sha: entry.sha });
        }
      }

      // Rewrite [[Page links]] in all remaining pages
      for (const key of otherMdPaths) {
        const text = blobs[files[key]] ?? "";
        const rewritten = remapPageLinks(text, from, to);
        if (rewritten !== text) {
          const newSha = await this.remote.createBlob(rewritten);
          changes.push({ path: key, sha: newSha });
          linksUpdated += 1;
        }
      }

      // Update favorites if present
      if (favSha) {
        const rawFavs = blobs[favSha] ?? "";
        const favs = parseFavorites(rawFavs);
        const remapped = remapFavoritesInside(favs, from, to);
        const serialized = serializeFavorites(remapped);
        if (serialized !== serializeFavorites(favs)) {
          const nextFavSha = await this.remote.createBlob(serialized);
          changes.push({ path: FAVORITES_PATH, sha: nextFavSha });
        }
      }

      const newTree = await this.remote.createTree(head.tree, changes);
      const commit = await this.remote.createCommit(
        `Move ${from} to ${to}`,
        newTree,
        head.commit,
      );
      const updated = await this.remote.updateRef(commit, head.commit);
      if (!updated) {
        throw new NotesBackendError(
          "conflict",
          "The notes branch was updated concurrently. Please retry.",
        );
      }

      return { from, to, movedCount, linksUpdated, commit };
    } catch (err) {
      wrapRemoteError(err);
    }
  }

  async trashPage(pagePath: string): Promise<TrashPageResult> {
    const path = validateNotePath(pagePath);
    const targetMd = `${path}.md`;

    try {
      const head = await this.remote.getHead();
      if (!head) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      const files = await this.remote.getFiles(head.tree);
      if (!files[targetMd]) {
        throw new NotesBackendError("not-found", `Page not found: ${path}`);
      }

      const { name: title } = splitPath(path);
      const prefix = `${path}/`;

      const deletedAt = this.now().toISOString();
      const baseId = deletedAt.replace(/[:.]/g, "-");
      let seq = 0;
      let trashId = `${baseId}-${seq}`;
      const allKeys = Object.keys(files);
      while (allKeys.some((k) => k.startsWith(`.trash/${trashId}/`))) {
        seq += 1;
        trashId = `${baseId}-${seq}`;
      }

      let subPageCount = 0;
      const changes: TreeChange[] = [];

      // Move main page file (reusing existing Git blob SHA)
      changes.push({ path: targetMd, sha: null });
      changes.push({
        path: `.trash/${trashId}/${title}.md`,
        sha: files[targetMd],
      });

      // Move all sub-pages and assets under `${path}/`
      for (const [key, sha] of Object.entries(files)) {
        if (!key.startsWith(prefix)) continue;
        if (isPagePath(key)) {
          subPageCount += 1;
        }
        const rest = key.slice(prefix.length);
        changes.push({ path: key, sha: null });
        changes.push({
          path: `.trash/${trashId}/${title}/${rest}`,
          sha,
        });
      }

      const itemMeta = JSON.stringify({
        title,
        originalPath: path,
        deletedAt,
        subPageCount,
      });
      const itemMetaSha = await this.remote.createBlob(itemMeta);
      changes.push({
        path: `.trash/${trashId}/.item.json`,
        sha: itemMetaSha,
      });

      // Update favorites if present
      const favSha = files[FAVORITES_PATH];
      if (favSha) {
        const rawFavs = await this.remote.getBlob(favSha);
        const favs = parseFavorites(rawFavs);
        const updatedFavs = forgetFavoritesInside(favs, path);
        const serialized = serializeFavorites(updatedFavs);
        if (serialized !== serializeFavorites(favs)) {
          const nextFavSha = await this.remote.createBlob(serialized);
          changes.push({ path: FAVORITES_PATH, sha: nextFavSha });
        }
      }

      const newTree = await this.remote.createTree(head.tree, changes);
      const commit = await this.remote.createCommit(
        `Trash ${path}`,
        newTree,
        head.commit,
      );
      const updated = await this.remote.updateRef(commit, head.commit);
      if (!updated) {
        throw new NotesBackendError(
          "conflict",
          "The notes branch was updated concurrently. Please retry.",
        );
      }

      return { trashedPath: path, trashId, subPageCount, commit };
    } catch (err) {
      wrapRemoteError(err);
    }
  }
}
