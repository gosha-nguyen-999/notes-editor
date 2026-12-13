import {
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import { mimeForFileName } from "../core/attachments";
import { notesFileSystem } from "../platform/index";
import { findMarkdownImages } from "./images-editor";

export interface ImageLightboxRequest {
  src: string;
  alt: string;
  fileName: string;
}

type CacheEntry =
  | { status: "loading"; listeners: Set<() => void> }
  | { status: "ready"; url: string; listeners: Set<() => void> }
  | { status: "missing"; listeners: Set<() => void> };

/** Per-editor cache of object URLs loaded from `notesFileSystem().readBytes`, revoked cleanly on clear/dispose. */
export class ImagePreviewCache {
  private readonly entries = new Map<string, CacheEntry>();
  private generation = 0;

  get version(): number {
    return this.generation;
  }

  getStatus(repoPath: string): { status: "loading" | "ready" | "missing"; url?: string } {
    const existing = this.entries.get(repoPath);
    if (existing) {
      return existing.status === "ready"
        ? { status: "ready", url: existing.url }
        : { status: existing.status };
    }

    const entry: CacheEntry = { status: "loading", listeners: new Set() };
    this.entries.set(repoPath, entry);
    const gen = this.generation;
    const fs = notesFileSystem();

    const load = async () => {
      try {
        if (!fs.readBytes) {
          throw new Error("Binary reads not supported");
        }
        const bytes = await fs.readBytes(repoPath);
        if (this.generation !== gen || this.entries.get(repoPath) !== entry) {
          return;
        }
        if (bytes.byteLength === 0) {
          this.markMissing(repoPath, entry);
          return;
        }
        const blob = new Blob([new Uint8Array(bytes)], {
          type: mimeForFileName(repoPath),
        });
        const url = URL.createObjectURL(blob);
        if (this.generation !== gen || this.entries.get(repoPath) !== entry) {
          URL.revokeObjectURL(url);
          return;
        }
        const readyEntry: CacheEntry = {
          status: "ready",
          url,
          listeners: entry.listeners,
        };
        this.entries.set(repoPath, readyEntry);
        for (const fn of readyEntry.listeners) fn();
      } catch {
        if (this.generation !== gen || this.entries.get(repoPath) !== entry) {
          return;
        }
        this.markMissing(repoPath, entry);
      }
    };

    void load();
    return { status: "loading" };
  }

  private markMissing(repoPath: string, prev: CacheEntry): void {
    const missingEntry: CacheEntry = {
      status: "missing",
      listeners: prev.listeners,
    };
    this.entries.set(repoPath, missingEntry);
    for (const fn of missingEntry.listeners) fn();
  }

  subscribe(repoPath: string, listener: () => void): () => void {
    let entry = this.entries.get(repoPath);
    if (!entry) {
      this.getStatus(repoPath);
      entry = this.entries.get(repoPath)!;
    }
    entry.listeners.add(listener);
    return () => {
      const cur = this.entries.get(repoPath);
      cur?.listeners.delete(listener);
    };
  }

  invalidate(repoPath: string): void {
    const entry = this.entries.get(repoPath);
    if (!entry) return;
    if (entry.status === "ready") {
      URL.revokeObjectURL(entry.url);
    }
    this.entries.delete(repoPath);
  }

  clear(): void {
    this.generation += 1;
    for (const entry of this.entries.values()) {
      if (entry.status === "ready") {
        URL.revokeObjectURL(entry.url);
      }
      entry.listeners.clear();
    }
    this.entries.clear();
  }
}

function fileNameFromRepoPath(repoPath: string): string {
  const slash = repoPath.lastIndexOf("/");
  return slash === -1 ? repoPath : repoPath.slice(slash + 1);
}

class InlineImageWidget extends WidgetType {
  private readonly repoPath: string;
  private readonly alt: string;
  private readonly cache: ImagePreviewCache;
  private readonly cacheVersion: number;
  private readonly onOpenLightbox: (req: ImageLightboxRequest) => void;
  private unsubscribe: (() => void) | null = null;

  constructor(
    repoPath: string,
    alt: string,
    cache: ImagePreviewCache,
    onOpenLightbox: (req: ImageLightboxRequest) => void,
  ) {
    super();
    this.repoPath = repoPath;
    this.alt = alt;
    this.cache = cache;
    this.cacheVersion = cache.version;
    this.onOpenLightbox = onOpenLightbox;
  }

  eq(other: InlineImageWidget): boolean {
    return (
      other.repoPath === this.repoPath &&
      other.alt === this.alt &&
      other.cache === this.cache &&
      other.cacheVersion === this.cacheVersion
    );
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-image-preview-block";
    const fileName = fileNameFromRepoPath(this.repoPath);

    const render = () => {
      wrap.textContent = "";
      const state = this.cache.getStatus(this.repoPath);
      if (state.status === "ready" && state.url) {
        const img = document.createElement("img");
        img.className = "cm-image-preview";
        img.src = state.url;
        img.alt = this.alt || fileName;
        img.title = this.alt || fileName;
        img.draggable = false;
        img.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onOpenLightbox({
            src: state.url!,
            alt: this.alt || fileName,
            fileName,
          });
        });
        img.addEventListener("error", () => {
          wrap.textContent = "";
          const missing = document.createElement("div");
          missing.className = "cm-image-placeholder cm-image-missing";
          missing.textContent = `Image not found: ${fileName}`;
          wrap.appendChild(missing);
        });
        wrap.appendChild(img);
      } else if (state.status === "missing") {
        const missing = document.createElement("div");
        missing.className = "cm-image-placeholder cm-image-missing";
        missing.textContent = `Image not found: ${fileName}`;
        wrap.appendChild(missing);
      } else {
        const loading = document.createElement("div");
        loading.className = "cm-image-placeholder";
        loading.textContent = "Loading image…";
        wrap.appendChild(loading);
      }
    };

    render();
    this.unsubscribe = this.cache.subscribe(this.repoPath, render);
    return wrap;
  }

  destroy(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export const setImagesPagePath = StateEffect.define<string>();

interface ImagesFieldState {
  pagePath: string;
  decos: DecorationSet;
}

function buildImageDecorations(
  docText: string,
  docLineAt: (lineNum: number) => { from: number; to: number },
  activeLineFrom: number,
  activeLineTo: number,
  pagePath: string,
  cache: ImagePreviewCache,
  onOpenLightbox: (req: ImageLightboxRequest) => void,
): DecorationSet {
  if (!pagePath) return Decoration.none;
  const images = findMarkdownImages(docText, pagePath);
  if (images.length === 0) return Decoration.none;

  const ranges: Range<Decoration>[] = [];
  for (const img of images) {
    if (img.repoPath === null) continue;
    const line = docLineAt(img.lineNumber);
    const cursorOnLine =
      activeLineTo >= line.from && activeLineFrom <= line.to;
    if (!cursorOnLine) {
      ranges.push(
        Decoration.mark({ class: "cm-md-image-dim" }).range(img.from, img.to),
      );
    }
    ranges.push(
      Decoration.widget({
        widget: new InlineImageWidget(
          img.repoPath,
          img.alt,
          cache,
          onOpenLightbox,
        ),
        block: true,
        side: 1,
      }).range(line.to),
    );
  }

  return Decoration.set(ranges, true);
}

/** CodeMirror 6 extension that renders inline local page-asset image previews below their markdown lines. */
export function imagesExtension(
  initialPagePath: string,
  cache: ImagePreviewCache,
  onOpenLightbox: (req: ImageLightboxRequest) => void,
): Extension {
  const field = StateField.define<ImagesFieldState>({
    create(state) {
      const sel = state.selection.main;
      return {
        pagePath: initialPagePath,
        decos: buildImageDecorations(
          state.doc.toString(),
          (n) => state.doc.line(n),
          sel.from,
          sel.to,
          initialPagePath,
          cache,
          onOpenLightbox,
        ),
      };
    },
    update(value, tr) {
      let pagePath = value.pagePath;
      let pathChanged = false;
      for (const eff of tr.effects) {
        if (eff.is(setImagesPagePath)) {
          pagePath = eff.value;
          pathChanged = true;
        }
      }
      if (!tr.docChanged && !tr.selection && !pathChanged) {
        return value;
      }
      const sel = tr.state.selection.main;
      return {
        pagePath,
        decos: buildImageDecorations(
          tr.state.doc.toString(),
          (n) => tr.state.doc.line(n),
          sel.from,
          sel.to,
          pagePath,
          cache,
          onOpenLightbox,
        ),
      };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
  });

  return [field];
}
