import { ASSETS_DIR, rewritePageAssetLinks } from "./attachments";
import type { FileSystem } from "./fs";
import {
  cleanPageName,
  compareNatural,
  copyName,
  findClash,
  type NameError,
} from "./names";
import { remapPageLinks } from "./page-links";

/** A page path is the page titles from the top joined with "/", e.g. "Work/Week 2". The top level's path is "". */
export interface TreeNode {
  name: string; // the title
  path: string;
  hasFile: boolean; // false for a folder with no matching .md file
  children: TreeNode[];
}

export type PageErrorCode =
  | "not-found"
  | "invalid-name"
  | "clash"
  | "into-itself";

export class PageError extends Error {
  code: PageErrorCode;
  nameError?: NameError; // with "invalid-name", from cleanPageName
  char?: string; // with "invalid-name" + "forbidden-char"
  clashWith?: string; // with "clash": the existing sibling's name as it is stored

  constructor(
    code: PageErrorCode,
    message: string,
    extra?: { nameError?: NameError; char?: string; clashWith?: string },
  ) {
    super(message);
    this.name = "PageError";
    this.code = code;
    if (extra?.nameError !== undefined) this.nameError = extra.nameError;
    if (extra?.char !== undefined) this.char = extra.char;
    if (extra?.clashWith !== undefined) this.clashWith = extra.clashWith;
  }
}

export function joinPath(parent: string, name: string): string {
  return parent === "" ? name : `${parent}/${name}`;
}

export function splitPath(path: string): { parent: string; name: string } {
  const idx = path.lastIndexOf("/");
  if (idx === -1) {
    return { parent: "", name: path };
  }
  return { parent: path.slice(0, idx), name: path.slice(idx + 1) };
}

export function mdPath(pagePath: string): string {
  return `${pagePath}.md`;
}

export async function listSiblingNames(
  fs: FileSystem,
  parent: string,
): Promise<string[]> {
  const entries = await fs.list(parent);
  const names = new Set<string>();

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.kind === "file") {
      if (entry.name.endsWith(".md")) {
        names.add(entry.name.slice(0, -3));
      }
    } else {
      names.add(entry.name);
    }
  }

  return [...names];
}

export async function tidyParentFolder(
  fs: FileSystem,
  parent: string,
): Promise<void> {
  if (parent === "") return;
  if ((await fs.exists(mdPath(parent))) !== "file") return;
  if ((await fs.exists(parent)) !== "dir") return;

  const remaining = await fs.list(parent);
  if (remaining.length === 0) {
    await fs.remove(parent);
  }
}

export class PageStore {
  private readonly fs: FileSystem;

  constructor(fs: FileSystem) {
    this.fs = fs;
  }

  async listTree(): Promise<TreeNode[]> {
    if (this.fs.listAll) {
      const all = await this.fs.listAll();
      return this.buildNodesFromMap("", all);
    }
    return this.buildNodes("");
  }

  async readMany(paths: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (paths.length === 0) return out;

    if (this.fs.readManyText) {
      const mdPaths = paths.map(mdPath);
      const texts = await this.fs.readManyText(mdPaths);
      for (let i = 0; i < paths.length; i++) {
        const text = texts[mdPaths[i]];
        if (text !== undefined) {
          out.set(paths[i], text);
        }
      }
      return out;
    }

    await Promise.all(
      paths.map(async (path) => {
        try {
          out.set(path, await this.read(path));
        } catch {
          // Skip unreadable or vanished pages
        }
      }),
    );
    return out;
  }

  async read(path: string): Promise<string> {
    if (path === "") {
      throw new PageError("not-found", "Page path cannot be empty");
    }

    if ((await this.fs.exists(mdPath(path))) === "file") {
      return this.fs.readText(mdPath(path));
    }
    if ((await this.fs.exists(path)) === "dir") {
      return "";
    }

    throw new PageError("not-found", `Page not found: ${path}`);
  }

  async write(path: string, text: string): Promise<void> {
    await this.requirePage(path);
    await this.fs.writeText(mdPath(path), text);
  }

  /** Returns the new page's path. `parent` is "" for the top level. */
  async createPage(parent: string, title: string): Promise<string> {
    await this.requireParent(parent);

    const cleanedName = this.cleanOrThrow(title);
    const siblings = await this.listSiblingNames(parent);
    const clash = findClash(cleanedName, siblings);
    if (clash !== null) {
      throw new PageError("clash", `Page already exists: ${clash}`, {
        clashWith: clash,
      });
    }

    const pagePath = joinPath(parent, cleanedName);
    await this.fs.writeText(mdPath(pagePath), "");
    return pagePath;
  }

  /** Returns the page's new path. */
  async rename(path: string, newTitle: string): Promise<string> {
    await this.requirePage(path);

    const cleanedName = this.cleanOrThrow(newTitle);
    const { parent, name: currentName } = splitPath(path);
    if (cleanedName === currentName) {
      return path;
    }

    const siblings = await this.listSiblingNames(parent);
    const clash = findClash(cleanedName, siblings, currentName);
    if (clash !== null) {
      throw new PageError("clash", `Page already exists: ${clash}`, {
        clashWith: clash,
      });
    }

    const newPath = joinPath(parent, cleanedName);
    const hasMdFile = (await this.fs.exists(mdPath(path))) === "file";
    if (hasMdFile) {
      await this.fs.rename(mdPath(path), mdPath(newPath));
    }
    if ((await this.fs.exists(path)) === "dir") {
      await this.fs.rename(path, newPath);
    }

    if (hasMdFile) {
      const text = await this.fs.readText(mdPath(newPath));
      const next = rewritePageAssetLinks(text, currentName, cleanedName);
      if (next !== text) {
        await this.fs.writeText(mdPath(newPath), next);
      }
    }

    await this.rewriteLinksAcrossAllPages(path, newPath);
    return newPath;
  }

  /** Returns the page's new path. `newParent` is "" for the top level. */
  async move(path: string, newParent: string): Promise<string> {
    await this.requirePage(path);

    if (
      newParent !== "" &&
      (newParent === path || newParent.startsWith(`${path}/`))
    ) {
      throw new PageError(
        "into-itself",
        `Cannot move page "${path}" into "${newParent}"`,
      );
    }

    await this.requireParent(newParent);

    const { parent: oldParent, name } = splitPath(path);
    if (oldParent === newParent) {
      return path;
    }

    const siblings = await this.listSiblingNames(newParent);
    const clash = findClash(name, siblings);
    if (clash !== null) {
      throw new PageError("clash", `Page already exists: ${clash}`, {
        clashWith: clash,
      });
    }

    const newPath = joinPath(newParent, name);
    if ((await this.fs.exists(mdPath(path))) === "file") {
      await this.fs.rename(mdPath(path), mdPath(newPath));
    }
    if ((await this.fs.exists(path)) === "dir") {
      await this.fs.rename(path, newPath);
    }

    await this.tidyParentFolder(oldParent);
    await this.rewriteLinksAcrossAllPages(path, newPath);
    return newPath;
  }

  async deletePage(path: string): Promise<void> {
    await this.requirePage(path);

    if ((await this.fs.exists(mdPath(path))) === "file") {
      await this.fs.remove(mdPath(path));
    }
    if ((await this.fs.exists(path)) === "dir") {
      await this.deleteMarkdownSubtree(path);
    }

    const { parent } = splitPath(path);
    await this.tidyParentFolder(parent);
  }

  /** Copies the page (and optionally every page below it) next to the original, under copyName. Returns the copy's path. */
  async duplicate(
    path: string,
    options?: { includeSubPages?: boolean },
  ): Promise<string> {
    if (path === "") {
      throw new PageError("not-found", "Page path cannot be empty");
    }

    const rootHasFile = (await this.fs.exists(mdPath(path))) === "file";
    const rootHasDir = (await this.fs.exists(path)) === "dir";
    if (!rootHasFile && !rootHasDir) {
      throw new PageError("not-found", `Page not found: ${path}`);
    }

    const childNodes = rootHasDir ? await this.buildNodes(path) : [];
    if (!rootHasFile && childNodes.length === 0) {
      throw new PageError("not-found", `Page not found: ${path}`);
    }

    const { parent, name } = splitPath(path);
    const siblings = await this.listSiblingNames(parent);
    const destName = copyName(name, siblings);
    const destRoot = joinPath(parent, destName);
    const includeSubPages = options?.includeSubPages ?? true;

    if (!includeSubPages) {
      const raw = rootHasFile ? await this.fs.readText(mdPath(path)) : "";
      const assets = await this.readPageAssetsForCopy(path, destRoot);
      const text = rewritePageAssetLinks(raw, name, destName);
      await this.fs.writeText(mdPath(destRoot), text);
      await this.writeCopiedAssets(assets);
      return destRoot;
    }

    const plan: Array<{ src: string; dest: string; hasFile: boolean }> = [
      { src: path, dest: destRoot, hasFile: rootHasFile },
    ];
    const collect = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        const rel = node.path.slice(path.length + 1);
        plan.push({
          src: node.path,
          dest: `${destRoot}/${rel}`,
          hasFile: node.hasFile,
        });
        if (node.children.length > 0) {
          collect(node.children);
        }
      }
    };
    collect(childNodes);

    // Read every source file and asset first before writing anything. Do not use readMany (it hides read errors).
    const toWrite = await Promise.all(
      plan.map(async (entry) => {
        const raw = entry.hasFile ? await this.fs.readText(mdPath(entry.src)) : "";
        let text = remapPageLinks(raw, path, destRoot);
        if (entry.src === path) {
          text = rewritePageAssetLinks(text, name, destName);
        }
        const assets = await this.readPageAssetsForCopy(entry.src, entry.dest);
        return {
          dest: entry.dest,
          text,
          assets,
        };
      }),
    );

    for (const file of toWrite) {
      await this.fs.writeText(mdPath(file.dest), file.text);
      await this.writeCopiedAssets(file.assets);
    }

    return destRoot;
  }

  private async rewriteLinksAcrossAllPages(
    fromPath: string,
    toPath: string,
  ): Promise<void> {
    const tree = await this.listTree();
    const filePaths: string[] = [];
    const collect = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.hasFile) {
          filePaths.push(node.path);
        }
        if (node.children.length > 0) {
          collect(node.children);
        }
      }
    };
    collect(tree);
    if (filePaths.length === 0) return;

    if (this.fs.readManyText) {
      const mdPaths = filePaths.map(mdPath);
      const texts = await this.fs.readManyText(mdPaths);
      for (const file of mdPaths) {
        const text = texts[file];
        if (text === undefined) continue;
        const next = remapPageLinks(text, fromPath, toPath);
        if (next !== text) {
          await this.fs.writeText(file, next);
        }
      }
      return;
    }

    for (const pagePath of filePaths) {
      const file = mdPath(pagePath);
      const text = await this.fs.readText(file);
      const next = remapPageLinks(text, fromPath, toPath);
      if (next !== text) {
        await this.fs.writeText(file, next);
      }
    }
  }

  /** Creates the missing X.md for folder-only pages. Returns the paths of the pages it created. */
  async fixMissingPages(): Promise<string[]> {
    const tree = await this.listTree();
    const created: string[] = [];

    const walk = async (nodes: TreeNode[]): Promise<void> => {
      for (const node of nodes) {
        if (!node.hasFile) {
          await this.fs.writeText(mdPath(node.path), "");
          created.push(node.path);
        }
        if (node.children.length > 0) {
          await walk(node.children);
        }
      }
    };

    await walk(tree);
    return created;
  }

  private buildNodesFromMap(
    dir: string,
    all: Record<string, { name: string; kind: "file" | "dir" }[]>,
  ): TreeNode[] {
    const entries = all[dir] ?? [];
    const mdNames = new Set<string>();
    const dirNames = new Set<string>();

    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.kind === "file") {
        if (entry.name.endsWith(".md")) {
          mdNames.add(entry.name.slice(0, -3));
        }
      } else {
        dirNames.add(entry.name);
      }
    }

    const candidateNames = new Set<string>([...mdNames, ...dirNames]);
    const nodes: TreeNode[] = [];

    for (const name of candidateNames) {
      const pagePath = joinPath(dir, name);
      const hasFile = mdNames.has(name);
      const children = dirNames.has(name)
        ? this.buildNodesFromMap(pagePath, all)
        : [];

      if (!hasFile && children.length === 0) {
        continue;
      }

      nodes.push({
        name,
        path: pagePath,
        hasFile,
        children,
      });
    }

    nodes.sort((a, b) => compareNatural(a.name, b.name));
    return nodes;
  }

  private async buildNodes(dir: string): Promise<TreeNode[]> {
    const entries = await this.fs.list(dir);
    const mdNames = new Set<string>();
    const dirNames = new Set<string>();

    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.kind === "file") {
        if (entry.name.endsWith(".md")) {
          mdNames.add(entry.name.slice(0, -3));
        }
      } else {
        dirNames.add(entry.name);
      }
    }

    const candidateNames = [...new Set<string>([...mdNames, ...dirNames])];
    const resolved = await Promise.all(
      candidateNames.map(async (name): Promise<TreeNode | null> => {
        const pagePath = joinPath(dir, name);
        const hasFile = mdNames.has(name);
        const children = dirNames.has(name)
          ? await this.buildNodes(pagePath)
          : [];

        if (!hasFile && children.length === 0) {
          return null;
        }

        return {
          name,
          path: pagePath,
          hasFile,
          children,
        };
      }),
    );

    const nodes = resolved.filter((n): n is TreeNode => n !== null);
    nodes.sort((a, b) => compareNatural(a.name, b.name));
    return nodes;
  }

  private async listSiblingNames(parent: string): Promise<string[]> {
    return listSiblingNames(this.fs, parent);
  }

  private async pageExists(path: string): Promise<boolean> {
    if (path === "") return false;
    if ((await this.fs.exists(mdPath(path))) === "file") return true;
    if ((await this.fs.exists(path)) === "dir") return true;
    return false;
  }

  private async requirePage(path: string): Promise<void> {
    if (!(await this.pageExists(path))) {
      throw new PageError("not-found", `Page not found: ${path}`);
    }
  }

  private async requireParent(parent: string): Promise<void> {
    if (parent === "") return;
    if (!(await this.pageExists(parent))) {
      throw new PageError("not-found", `Parent page not found: ${parent}`);
    }
  }

  private cleanOrThrow(title: string): string {
    const cleaned = cleanPageName(title);
    if (!cleaned.ok) {
      throw new PageError(
        "invalid-name",
        `Invalid page name: ${cleaned.error}`,
        { nameError: cleaned.error, char: cleaned.char },
      );
    }
    return cleaned.name;
  }

  private async readPageAssetsForCopy(
    srcPagePath: string,
    destPagePath: string,
  ): Promise<Array<{ dest: string; data: Uint8Array | string }>> {
    const srcAssetsDir = `${srcPagePath}/${ASSETS_DIR}`;
    const entries = await this.fs.list(srcAssetsDir);
    const files = entries.filter(
      (e) => e.kind === "file" && !e.name.startsWith("."),
    );
    if (files.length === 0) return [];

    return Promise.all(
      files.map(async (entry) => {
        const srcPath = `${srcAssetsDir}/${entry.name}`;
        const destPath = `${destPagePath}/${ASSETS_DIR}/${entry.name}`;
        const data = this.fs.readBytes
          ? await this.fs.readBytes(srcPath)
          : await this.fs.readText(srcPath);
        return { dest: destPath, data };
      }),
    );
  }

  private async writeCopiedAssets(
    assets: Array<{ dest: string; data: Uint8Array | string }>,
  ): Promise<void> {
    for (const asset of assets) {
      if (asset.data instanceof Uint8Array && this.fs.writeBytes) {
        await this.fs.writeBytes(asset.dest, asset.data);
      } else {
        const text =
          typeof asset.data === "string"
            ? asset.data
            : new TextDecoder("utf-8").decode(asset.data);
        await this.fs.writeText(asset.dest, text);
      }
    }
  }

  private async deleteAssetsDir(assetsDir: string): Promise<void> {
    const entries = await this.fs.list(assetsDir);
    for (const entry of entries) {
      if (entry.kind === "file" && !entry.name.startsWith(".")) {
        await this.fs.remove(`${assetsDir}/${entry.name}`);
      }
    }
    const remaining = await this.fs.list(assetsDir);
    if (remaining.length === 0) {
      await this.fs.remove(assetsDir);
    }
  }

  private async deleteMarkdownSubtree(dir: string): Promise<void> {
    const entries = await this.fs.list(dir);
    for (const entry of entries) {
      const childPath = `${dir}/${entry.name}`;
      if (entry.kind === "dir" && entry.name === ASSETS_DIR) {
        await this.deleteAssetsDir(childPath);
        continue;
      }
      if (entry.name.startsWith(".")) continue;
      if (entry.kind === "file") {
        if (entry.name.endsWith(".md")) {
          await this.fs.remove(childPath);
        }
      } else {
        await this.deleteMarkdownSubtree(childPath);
      }
    }

    const remaining = await this.fs.list(dir);
    if (remaining.length === 0) {
      await this.fs.remove(dir);
    }
  }

  private async tidyParentFolder(parent: string): Promise<void> {
    return tidyParentFolder(this.fs, parent);
  }
}
