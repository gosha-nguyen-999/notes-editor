import { rewritePageAssetLinks } from "./attachments";
import type { FileSystem } from "./fs";
import { cleanPageName, findClash } from "./names";
import { countSubPages } from "./page-paths";
import {
  joinPath,
  listSiblingNames,
  mdPath,
  PageError,
  PageStore,
  splitPath,
  tidyParentFolder,
} from "./pages";

export const TRASH_DAYS = 30;

const TRASH_DIR = ".trash";
const ITEM_FILE = ".item.json";
const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrashItem {
  id: string;
  title: string;
  originalPath: string;
  deletedAt: string;
  subPageCount: number;
}

interface StoredMeta {
  title: string;
  originalPath: string;
  deletedAt: string;
  subPageCount: number;
}

async function removeRecursive(fs: FileSystem, path: string): Promise<void> {
  const kind = await fs.exists(path);
  if (kind === null) return;
  if (kind === "file") {
    await fs.remove(path);
    return;
  }

  const entries = await fs.list(path);
  for (const entry of entries) {
    await removeRecursive(fs, `${path}/${entry.name}`);
  }
  await fs.remove(path);
}

export class Trash {
  private readonly fs: FileSystem;
  private readonly store: PageStore;
  private readonly now: () => Date;

  constructor(fs: FileSystem, now: () => Date = () => new Date()) {
    this.fs = fs;
    this.store = new PageStore(fs);
    this.now = now;
  }

  /** Moves the page, its sub-pages and every other file in its folder. Tidies the parent's folder like deletePage. PageError "not-found" if missing. */
  async moveToTrash(path: string): Promise<TrashItem> {
    if (path === "") {
      throw new PageError("not-found", "Page path cannot be empty");
    }

    const hasFile = (await this.fs.exists(mdPath(path))) === "file";
    const hasDir = (await this.fs.exists(path)) === "dir";
    if (!hasFile && !hasDir) {
      throw new PageError("not-found", `Page not found: ${path}`);
    }

    const tree = await this.store.listTree();
    const subPageCount = countSubPages(tree, path);
    const { parent, name: title } = splitPath(path);

    const deletedAt = this.now().toISOString();
    const baseId = deletedAt.replace(/[:.]/g, "-");
    let seq = 0;
    let id = `${baseId}-${seq}`;
    while ((await this.fs.exists(`${TRASH_DIR}/${id}`)) !== null) {
      seq += 1;
      id = `${baseId}-${seq}`;
    }

    const itemDir = `${TRASH_DIR}/${id}`;
    const meta: StoredMeta = {
      title,
      originalPath: path,
      deletedAt,
      subPageCount,
    };

    // Write .item.json first, then move the page and its folder
    await this.fs.writeText(`${itemDir}/${ITEM_FILE}`, JSON.stringify(meta));
    if (hasFile) {
      await this.fs.rename(mdPath(path), `${itemDir}/${title}.md`);
    }
    if (hasDir) {
      await this.fs.rename(path, `${itemDir}/${title}`);
    }

    await tidyParentFolder(this.fs, parent);

    return { id, ...meta };
  }

  /** Newest first. */
  async list(): Promise<TrashItem[]> {
    const entries = await this.fs.list(TRASH_DIR);
    const items: TrashItem[] = [];

    for (const entry of entries) {
      if (entry.kind !== "dir") continue;
      const item = await this.readValidItem(entry.name);
      if (item !== null) {
        items.push(item);
      }
    }

    items.sort((a, b) => {
      const diff = Date.parse(b.deletedAt) - Date.parse(a.deletedAt);
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    });

    return items;
  }

  /** Back under the original parent, or the top level if that page no longer exists.
   *  If the name is taken (ignoring capitals): "Name (2)", "Name (3)"… Returns the restored path. */
  async restore(id: string): Promise<string> {
    const item = await this.readValidItem(id);
    if (item === null) {
      throw new PageError("not-found", `Trash item not found: ${id}`);
    }

    const { parent: origParent } = splitPath(item.originalPath);
    const parentExists =
      origParent === "" ||
      (await this.fs.exists(mdPath(origParent))) === "file" ||
      (await this.fs.exists(origParent)) === "dir";
    const targetParent = parentExists ? origParent : "";

    const siblings = await listSiblingNames(this.fs, targetParent);
    let candidate = item.title;
    let suffix = 2;
    while (findClash(candidate, siblings) !== null) {
      candidate = `${item.title} (${suffix})`;
      suffix += 1;
    }

    const itemDir = `${TRASH_DIR}/${id}`;
    const destPath = joinPath(targetParent, candidate);

    const hasMd = (await this.fs.exists(`${itemDir}/${item.title}.md`)) === "file";
    if (hasMd) {
      await this.fs.rename(`${itemDir}/${item.title}.md`, mdPath(destPath));
    }
    if ((await this.fs.exists(`${itemDir}/${item.title}`)) === "dir") {
      await this.fs.rename(`${itemDir}/${item.title}`, destPath);
    }
    if (hasMd && candidate !== item.title) {
      const text = await this.fs.readText(mdPath(destPath));
      const next = rewritePageAssetLinks(text, item.title, candidate);
      if (next !== text) {
        await this.fs.writeText(mdPath(destPath), next);
      }
    }

    await removeRecursive(this.fs, itemDir);
    await this.tidyTrashDir();

    return destPath;
  }

  async deleteForever(id: string): Promise<void> {
    const item = await this.readValidItem(id);
    if (item === null) {
      throw new PageError("not-found", `Trash item not found: ${id}`);
    }

    await removeRecursive(this.fs, `${TRASH_DIR}/${id}`);
    await this.tidyTrashDir();
  }

  /** Removes everything in .trash. */
  async emptyTrash(): Promise<void> {
    if ((await this.fs.exists(TRASH_DIR)) === null) {
      return;
    }
    await removeRecursive(this.fs, TRASH_DIR);
  }

  /** Removes items deleted TRASH_DAYS or more days ago. Returns how many. */
  async purgeExpired(): Promise<number> {
    const nowMs = this.now().getTime();
    const cutoffMs = TRASH_DAYS * DAY_MS;
    const items = await this.list();

    let removed = 0;
    for (const item of items) {
      const ageMs = nowMs - Date.parse(item.deletedAt);
      if (ageMs >= cutoffMs) {
        await removeRecursive(this.fs, `${TRASH_DIR}/${item.id}`);
        removed += 1;
      }
    }

    if (removed > 0) {
      await this.tidyTrashDir();
    }

    return removed;
  }

  private async readValidItem(id: string): Promise<TrashItem | null> {
    if (
      !id ||
      id.startsWith(".") ||
      id.includes("/") ||
      id.includes("\\") ||
      id === ".."
    ) {
      return null;
    }

    const itemDir = `${TRASH_DIR}/${id}`;
    if ((await this.fs.exists(itemDir)) !== "dir") {
      return null;
    }

    const metaPath = `${itemDir}/${ITEM_FILE}`;
    if ((await this.fs.exists(metaPath)) !== "file") {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(await this.fs.readText(metaPath));
    } catch {
      return null;
    }

    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }

    const { title, originalPath, deletedAt, subPageCount } = parsed as Record<
      string,
      unknown
    >;

    if (
      typeof title !== "string" ||
      title.length === 0 ||
      typeof originalPath !== "string" ||
      originalPath.length === 0 ||
      typeof deletedAt !== "string" ||
      Number.isNaN(Date.parse(deletedAt)) ||
      typeof subPageCount !== "number" ||
      !Number.isFinite(subPageCount) ||
      subPageCount < 0
    ) {
      return null;
    }

    const cleanedTitle = cleanPageName(title);
    if (!cleanedTitle.ok || cleanedTitle.name !== title) {
      return null;
    }

    const segments = originalPath.split("/");
    if (segments.length === 0 || segments[segments.length - 1] !== title) {
      return null;
    }
    for (const seg of segments) {
      const cleanedSeg = cleanPageName(seg);
      if (!cleanedSeg.ok || cleanedSeg.name !== seg) {
        return null;
      }
    }

    const hasFile = (await this.fs.exists(`${itemDir}/${title}.md`)) === "file";
    const hasDir = (await this.fs.exists(`${itemDir}/${title}`)) === "dir";
    if (!hasFile && !hasDir) {
      return null;
    }

    return { id, title, originalPath, deletedAt, subPageCount };
  }

  private async tidyTrashDir(): Promise<void> {
    if ((await this.fs.exists(TRASH_DIR)) !== "dir") return;
    const remaining = await this.fs.list(TRASH_DIR);
    if (remaining.length === 0) {
      await this.fs.remove(TRASH_DIR);
    }
  }
}

/** The grey line under an item: "3 sub-pages · from Work › Week 2 · 29 days left". See the tests. */
export function describeTrashItem(item: TrashItem, now: Date): string {
  const parts: string[] = [];

  if (item.subPageCount > 0) {
    parts.push(
      item.subPageCount === 1
        ? "1 sub-page"
        : `${item.subPageCount} sub-pages`,
    );
  }

  const slashIdx = item.originalPath.lastIndexOf("/");
  if (slashIdx !== -1) {
    const parent = item.originalPath.slice(0, slashIdx);
    parts.push(`from ${parent.split("/").join(" › ")}`);
  }

  const remainingMs =
    TRASH_DAYS * DAY_MS - (now.getTime() - Date.parse(item.deletedAt));
  if (remainingMs <= 0) {
    parts.push("Deleted soon");
  } else {
    const days = Math.ceil(remainingMs / DAY_MS);
    parts.push(days === 1 ? "1 day left" : `${days} days left`);
  }

  return parts.join(" · ");
}
