import { unzipSync } from "fflate";
import {
  cleanAssetFileName,
  formatImageMarkdown,
  isImageFileName,
  MAX_ATTACHMENT_BYTES,
  pageAssetsDir,
  uniqueAssetName,
} from "./attachments";
import type { FileSystem } from "./fs";
import { cleanPageName, findClash } from "./names";
import { formatPageLink } from "./page-links";
import { listSiblingNames, mdPath } from "./pages";
import { formatAttachmentMarkdown } from "../editor/attachments-editor";

const MAX_EXTRACTED_BYTES = 250 * 1024 * 1024; // 250 MiB zip-bomb guard
const MAX_NESTED_ZIP_DEPTH = 3;

const NOTION_ID_SUFFIX_RE = /^(.*?)\s+([0-9a-fA-F]{32})$/;
const NOTION_URL_ID_RE =
  /^https?:\/\/(?:www\.)?notion\.(?:so|site)\/.*?(?:[/?#&=_-]|^)([0-9a-fA-F]{32})(?:[/?#&]|$)/i;
const EXTERNAL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const FORBIDDEN_TITLE_CHARS_RE = /[\\/:*?"<>|\x00-\x1f]/g;

const textDecoder = new TextDecoder("utf-8");
const textEncoder = new TextEncoder();

export interface NotionImportProgress {
  phase: "extracting" | "importing";
  done: number;
  total: number;
  currentPage?: string;
}

export interface NotionImportWarning {
  sourcePath: string;
  reason:
    | "too-large"
    | "missing-asset"
    | "unsupported-file"
    | "invalid-zip-entry";
  message: string;
}

export interface NotionImportResult {
  rootPath: string;
  pagesImported: number;
  imagesImported: number;
  attachmentsImported: number;
  warnings: NotionImportWarning[];
}

export interface NotionConvertContext {
  pagePath: string;
  resolvePageLink: (href: string) => string | null;
  importAsset: (src: string) => string | null;
}

export interface NotionImportOptions {
  fs: FileSystem;
  zipBytes: Uint8Array;
  rootFolderName?: string;
  onProgress?: (progress: NotionImportProgress) => void;
}

/** Strips Notion's trailing ` <32-hex-id>` suffix from a file stem or folder name. */
export function stripNotionId(rawName: string): {
  title: string;
  notionId: string | null;
} {
  const trimmed = rawName.trim();
  const match = NOTION_ID_SUFFIX_RE.exec(trimmed);
  if (match) {
    const title = match[1].trim();
    if (title.length > 0) {
      return { title, notionId: match[2].toLowerCase() };
    }
  }
  return { title: trimmed, notionId: null };
}

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

function trimToUtf8Bytes(text: string, maxBytes: number): string {
  if (utf8ByteLength(text) <= maxBytes) return text;
  let out = "";
  let used = 0;
  for (const ch of text) {
    const b = utf8ByteLength(ch);
    if (used + b > maxBytes) break;
    out += ch;
    used += b;
  }
  return out;
}

/** Cleans a Notion title into a valid Notes Editor page name (NFC, forbidden/control chars replaced,
 *  Windows reserved names guarded, 255-byte UTF-8 limit; falls back to "Untitled"). */
export function cleanImportedTitle(rawTitle: string): string {
  let candidate = rawTitle
    .normalize("NFC")
    .replace(FORBIDDEN_TITLE_CHARS_RE, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");

  if (!candidate) return "Untitled";

  // Trim to <= 252 UTF-8 bytes so `${candidate}.md` is always <= 255 bytes
  if (utf8ByteLength(candidate) > 252) {
    candidate = trimToUtf8Bytes(candidate, 252).replace(/[.\s]+$/g, "");
  }

  const checked = cleanPageName(candidate);
  if (!checked.ok) {
    return "Untitled";
  }
  return checked.name;
}

/* ---------- Pure-TS HTML parser & Notion HTML -> Markdown converter ---------- */

type HtmlNode =
  | { type: "text"; text: string }
  | {
      type: "element";
      tag: string;
      attrs: Record<string, string>;
      children: HtmlNode[];
    };

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const SKIP_CONTENT_TAGS = new Set(["head", "style", "script", "svg", "noscript"]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (full, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = parseInt(body.slice(2), 16);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return full;
          }
        }
        return full;
      }
      if (body.startsWith("#")) {
        const code = parseInt(body.slice(1), 10);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return full;
          }
        }
        return full;
      }
      return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? full;
    },
  );
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[name] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseHtml(html: string): HtmlNode[] {
  const root: { type: "element"; tag: string; attrs: Record<string, string>; children: HtmlNode[] } = {
    type: "element",
    tag: "#root",
    attrs: {},
    children: [],
  };
  const stack = [root];
  const len = html.length;
  let i = 0;

  while (i < len) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      const text = decodeHtmlEntities(html.slice(i));
      if (text) stack[stack.length - 1].children.push({ type: "text", text });
      break;
    }

    if (lt > i) {
      const text = decodeHtmlEntities(html.slice(i, lt));
      if (text) stack[stack.length - 1].children.push({ type: "text", text });
    }

    // Comments <!-- ... -->
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // DOCTYPE / declarations <! ... > or <? ... ?>
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Closing tag </tag>
    if (html[lt + 1] === "/") {
      const end = html.indexOf(">", lt + 2);
      if (end === -1) break;
      const closeTag = html.slice(lt + 2, end).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      i = end + 1;
      continue;
    }

    // Opening tag <tag ...>
    let pos = lt + 1;
    let inQuote: string | null = null;
    let gt = -1;
    while (pos < len) {
      const ch = html[pos];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === ">") {
        gt = pos;
        break;
      }
      pos++;
    }
    if (gt === -1) break;

    let inside = html.slice(lt + 1, gt).trim();
    const selfClosing = inside.endsWith("/");
    if (selfClosing) {
      inside = inside.slice(0, -1).trim();
    }

    const spaceIdx = inside.search(/\s/);
    const tag = (spaceIdx === -1 ? inside : inside.slice(0, spaceIdx)).toLowerCase();
    const attrStr = spaceIdx === -1 ? "" : inside.slice(spaceIdx + 1);

    if (!tag || !/^[a-z][a-z0-9-]*$/i.test(tag)) {
      i = gt + 1;
      continue;
    }

    if (SKIP_CONTENT_TAGS.has(tag)) {
      if (selfClosing) {
        i = gt + 1;
        continue;
      }
      const closeRe = new RegExp(`</${tag}\\s*>`, "i");
      const rest = html.slice(gt + 1);
      const m = closeRe.exec(rest);
      i = m ? gt + 1 + m.index + m[0].length : len;
      continue;
    }

    const el: HtmlNode & { type: "element" } = {
      type: "element",
      tag,
      attrs: attrStr ? parseAttributes(attrStr) : {},
      children: [],
    };
    stack[stack.length - 1].children.push(el);
    if (!selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(el);
    }
    i = gt + 1;
  }

  return root.children;
}

function hasClass(el: HtmlNode & { type: "element" }, cls: string): boolean {
  const c = el.attrs.class;
  if (!c) return false;
  return c.split(/\s+/).includes(cls);
}

function rawTextOf(nodes: readonly HtmlNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += n.text;
    } else if (n.tag === "br") {
      out += "\n";
    } else {
      out += rawTextOf(n.children);
    }
  }
  return out;
}

function findFirstElement(
  nodes: readonly HtmlNode[],
  predicate: (el: HtmlNode & { type: "element" }) => boolean,
): (HtmlNode & { type: "element" }) | null {
  for (const n of nodes) {
    if (n.type === "element") {
      if (predicate(n)) return n;
      const nested = findFirstElement(n.children, predicate);
      if (nested) return nested;
    }
  }
  return null;
}

function shortTitleOf(pagePath: string): string {
  const slash = pagePath.lastIndexOf("/");
  return slash === -1 ? pagePath : pagePath.slice(slash + 1);
}

function cleanPageLinkLabel(rawLabel: string): string {
  return rawLabel
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatResolvedPageLink(target: string, label: string): string {
  const trimmedLabel = cleanPageLinkLabel(label).normalize("NFC");
  const shortTitle = shortTitleOf(target).normalize("NFC");
  if (
    trimmedLabel.length > 0 &&
    trimmedLabel.toLowerCase() !== shortTitle.toLowerCase()
  ) {
    return formatPageLink(target, trimmedLabel);
  }
  return formatPageLink(target);
}

function renderAnchor(
  href: string,
  label: string,
  ctx: NotionConvertContext,
): string {
  const cleanHref = href.trim();
  const cleanLabel = label.trim();
  if (!cleanHref) return cleanLabel;

  const pageTarget = ctx.resolvePageLink(cleanHref);
  if (pageTarget !== null) {
    return formatResolvedPageLink(pageTarget, cleanLabel);
  }

  if (EXTERNAL_SCHEME_RE.test(cleanHref)) {
    if (/^(javascript|data|vbscript):/i.test(cleanHref)) {
      return cleanLabel;
    }
    if (!cleanLabel || cleanLabel === cleanHref) {
      return cleanHref;
    }
    return `[${cleanLabel}](${cleanHref})`;
  }

  if (cleanHref.startsWith("#")) {
    return cleanLabel;
  }

  const savedName = ctx.importAsset(cleanHref);
  if (savedName !== null) {
    return formatAttachmentMarkdown(ctx.pagePath, savedName, cleanLabel || savedName);
  }
  return cleanLabel;
}

function renderImageElement(
  el: HtmlNode & { type: "element" },
  ctx: NotionConvertContext,
  fallbackAlt = "",
): string {
  const src = (el.attrs.src ?? "").trim();
  const alt = (el.attrs.alt ?? "").trim() || fallbackAlt.trim();
  if (!src) return "";
  if (/^https?:\/\//i.test(src)) {
    const cleanAlt = alt.replace(/[\r\n[\]]/g, " ").replace(/\s+/g, " ").trim();
    return `![${cleanAlt}](${src})`;
  }
  if (EXTERNAL_SCHEME_RE.test(src)) {
    return "";
  }
  const saved = ctx.importAsset(src);
  if (saved !== null) {
    return formatImageMarkdown(ctx.pagePath, saved, alt);
  }
  return "";
}

function wrapInlineCode(code: string): string {
  if (!code.includes("`")) return `\`${code}\``;
  const maxRun = Math.max(
    1,
    ...(code.match(/`+/g) ?? []).map((m) => m.length),
  );
  const fence = "`".repeat(maxRun + 1);
  const pad = code.startsWith("`") || code.endsWith("`") ? " " : "";
  return `${fence}${pad}${code}${pad}${fence}`;
}

const NOTION_ICON_SRC_RE =
  /^https?:\/\/(?:app\.notion\.com|www\.notion\.so)\/icons\//i;

function renderInline(
  nodes: readonly HtmlNode[],
  ctx: NotionConvertContext,
  insideLink = false,
): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") {
      out += node.text.replace(/\s+/g, " ");
      continue;
    }

    switch (node.tag) {
      case "br":
        out += "\n";
        break;
      case "strong":
      case "b": {
        const inner = renderInline(node.children, ctx, insideLink).trim();
        if (inner) out += `**${inner}**`;
        break;
      }
      case "em":
      case "i": {
        const inner = renderInline(node.children, ctx, insideLink).trim();
        if (inner) out += `*${inner}*`;
        break;
      }
      case "s":
      case "del":
      case "strike": {
        const inner = renderInline(node.children, ctx, insideLink).trim();
        if (inner) out += `~~${inner}~~`;
        break;
      }
      case "code": {
        const raw = rawTextOf(node.children).replace(/\r\n?/g, "\n");
        if (raw) out += wrapInlineCode(raw);
        break;
      }
      case "a": {
        const href = node.attrs.href ?? "";
        const label = renderInline(node.children, ctx, true);
        out += renderAnchor(href, label, ctx);
        break;
      }
      case "img": {
        const src = (node.attrs.src ?? "").trim();
        if (
          insideLink &&
          (hasClass(node, "icon") || NOTION_ICON_SRC_RE.test(src))
        ) {
          break;
        }
        out += renderImageElement(node, ctx);
        break;
      }
      case "input":
        break;
      default: {
        if (node.tag === "div" && hasClass(node, "checkbox")) {
          break;
        }
        out += renderInline(node.children, ctx, insideLink);
        break;
      }
    }
  }
  return out;
}

function renderTable(
  el: HtmlNode & { type: "element" },
  ctx: NotionConvertContext,
): string {
  const rows: string[][] = [];
  const collectRows = (nodes: readonly HtmlNode[]) => {
    for (const n of nodes) {
      if (n.type !== "element") continue;
      if (n.tag === "tr") {
        const cells: string[] = [];
        for (const c of n.children) {
          if (c.type === "element" && (c.tag === "th" || c.tag === "td")) {
            const cell = renderInline(c.children, ctx)
              .trim()
              .replace(/\n+/g, "<br>")
              .replace(/\|/g, "\\|");
            cells.push(cell);
          }
        }
        if (cells.length > 0) rows.push(cells);
      } else if (
        n.tag === "thead" ||
        n.tag === "tbody" ||
        n.tag === "tfoot"
      ) {
        collectRows(n.children);
      }
    }
  };
  collectRows(el.children);
  if (rows.length === 0) return "";

  const colCount = Math.max(...rows.map((r) => r.length));
  const norm = (row: string[]) => {
    const padded = [...row];
    while (padded.length < colCount) padded.push("");
    return `| ${padded.join(" | ")} |`;
  };
  const sep = `| ${Array(colCount).fill("---").join(" | ")} |`;
  return [norm(rows[0]), sep, ...rows.slice(1).map(norm)].join("\n");
}

function renderListElement(
  el: HtmlNode & { type: "element" },
  ctx: NotionConvertContext,
  depth: number,
): string {
  // Notion toggle list: <ul class="toggle"><li><details>...</details></li></ul>
  if (el.tag === "ul" && hasClass(el, "toggle")) {
    const parts: string[] = [];
    for (const child of el.children) {
      if (child.type !== "element" || child.tag !== "li") continue;
      const rendered = renderBlocks(child.children, ctx, depth);
      if (rendered) parts.push(rendered);
    }
    return parts.join("\n\n");
  }

  const isTodo = el.tag === "ul" && hasClass(el, "to-do-list");
  const isOrdered = el.tag === "ol";
  const indent = "\t".repeat(depth);
  const lines: string[] = [];
  let itemNum = 1;
  if (isOrdered && el.attrs.start) {
    const parsedStart = Number.parseInt(el.attrs.start, 10);
    if (Number.isInteger(parsedStart) && parsedStart > 0) {
      itemNum = parsedStart;
    }
  }

  for (const child of el.children) {
    if (child.type !== "element" || child.tag !== "li") continue;

    let checked: boolean | null = null;
    if (isTodo) {
      checked = false;
      const box = findFirstElement(
        child.children,
        (n) =>
          hasClass(n, "checkbox-on") ||
          hasClass(n, "checkbox-off") ||
          (n.tag === "input" && n.attrs.type === "checkbox"),
      );
      if (box) {
        if (hasClass(box, "checkbox-on") || "checked" in box.attrs) {
          checked = true;
        }
      }
    }

    const inlineNodes: HtmlNode[] = [];
    const nestedBlocks: string[] = [];

    for (const c of child.children) {
      if (c.type === "element" && (c.tag === "ul" || c.tag === "ol")) {
        const sub = renderListElement(c, ctx, depth + 1);
        if (sub) nestedBlocks.push(sub);
      } else if (c.type === "element" && c.tag === "details") {
        const det = renderDetailsElement(c, ctx);
        if (det) nestedBlocks.push(det);
      } else if (c.type === "element" && hasClass(c, "checkbox")) {
        // skip checkbox marker div
      } else if (
        c.type === "element" &&
        c.tag === "input" &&
        c.attrs.type === "checkbox"
      ) {
        // skip checkbox input
      } else {
        inlineNodes.push(c);
      }
    }

    const text = renderInline(inlineNodes, ctx).trim();
    let prefix: string;
    if (isTodo) {
      prefix = `${indent}- [${checked ? "x" : " "}]`;
    } else if (isOrdered) {
      prefix = `${indent}${itemNum}.`;
      itemNum++;
    } else {
      prefix = `${indent}-`;
    }

    if (text) {
      lines.push(`${prefix} ${text}`);
    } else if (nestedBlocks.length === 0) {
      lines.push(prefix);
    }

    for (const sub of nestedBlocks) {
      lines.push(sub);
    }
  }

  return lines.join("\n");
}

function renderDetailsElement(
  el: HtmlNode & { type: "element" },
  ctx: NotionConvertContext,
): string {
  const isOpen = "open" in el.attrs;
  let summaryText = "";
  const bodyNodes: HtmlNode[] = [];
  for (const child of el.children) {
    if (child.type === "element" && child.tag === "summary" && !summaryText) {
      summaryText = renderInline(child.children, ctx)
        .replace(/\n+/g, " ")
        .trim();
    } else {
      bodyNodes.push(child);
    }
  }
  const title = summaryText || "Toggle";
  const body = renderBlocks(bodyNodes, ctx, 0).trim();
  const openTag = isOpen ? "<details open>" : "<details>";
  return `${openTag}\n<summary>${title}</summary>\n\n${body}\n\n</details>`;
}

function renderBlocks(
  nodes: readonly HtmlNode[],
  ctx: NotionConvertContext,
  listDepth: number,
): string {
  const blocks: { text: string; isOrderedList: boolean }[] = [];
  let inlineBuf: HtmlNode[] = [];

  const pushBlock = (text: string, isOrderedList = false) => {
    if (text) blocks.push({ text, isOrderedList });
  };

  const flushInline = () => {
    if (inlineBuf.length === 0) return;
    const text = renderInline(inlineBuf, ctx).trim();
    inlineBuf = [];
    if (text) pushBlock(text);
  };

  for (const node of nodes) {
    if (node.type === "text") {
      if (node.text.trim().length > 0) {
        inlineBuf.push(node);
      } else if (inlineBuf.length > 0) {
        inlineBuf.push(node);
      }
      continue;
    }

    switch (node.tag) {
      case "html":
      case "body":
      case "article":
      case "main":
      case "section":
      case "header":
      case "div": {
        flushInline();
        const inner = renderBlocks(node.children, ctx, listDepth);
        if (inner) pushBlock(inner);
        break;
      }

      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6": {
        flushInline();
        const level = Number(node.tag[1]);
        const text = renderInline(node.children, ctx)
          .replace(/\n+/g, " ")
          .trim();
        if (text) pushBlock(`${"#".repeat(level)} ${text}`);
        break;
      }

      case "p": {
        flushInline();
        const text = renderInline(node.children, ctx).trim();
        if (text) pushBlock(text);
        break;
      }

      case "hr": {
        flushInline();
        pushBlock("---");
        break;
      }

      case "pre": {
        flushInline();
        const codeEl = findFirstElement(node.children, (e) => e.tag === "code");
        let lang = "";
        if (codeEl?.attrs.class) {
          const m = /language-([a-zA-Z0-9_+-]+)/.exec(codeEl.attrs.class);
          if (m) lang = m[1];
        }
        const raw = rawTextOf(codeEl ? codeEl.children : node.children)
          .replace(/\r\n?/g, "\n")
          .replace(/\n$/, "");
        const maxTicks = Math.max(
          2,
          ...(raw.match(/`+/g) ?? []).map((t) => t.length),
        );
        const fence = "`".repeat(maxTicks + 1);
        pushBlock(`${fence}${lang}\n${raw}\n${fence}`);
        break;
      }

      case "blockquote": {
        flushInline();
        const inner = renderBlocks(node.children, ctx, 0).trim();
        if (inner) {
          pushBlock(
            inner
              .split("\n")
              .map((line) => (line.length > 0 ? `> ${line}` : ">"))
              .join("\n"),
          );
        }
        break;
      }

      case "details": {
        flushInline();
        pushBlock(renderDetailsElement(node, ctx));
        break;
      }

      case "ul":
      case "ol": {
        flushInline();
        const list = renderListElement(node, ctx, listDepth);
        if (list) pushBlock(list, node.tag === "ol");
        break;
      }

      case "figure": {
        flushInline();
        if (hasClass(node, "callout")) {
          const inner = renderBlocks(node.children, ctx, 0).trim();
          if (inner) {
            pushBlock(
              inner
                .split("\n")
                .map((line) => (line.length > 0 ? `> ${line}` : ">"))
                .join("\n"),
            );
          }
        } else if (hasClass(node, "link-to-page")) {
          const a = findFirstElement(node.children, (e) => e.tag === "a");
          if (a) {
            const linked = renderAnchor(
              a.attrs.href ?? "",
              renderInline(a.children, ctx),
              ctx,
            );
            if (linked) pushBlock(linked);
          }
        } else {
          const img = findFirstElement(node.children, (e) => e.tag === "img");
          if (img) {
            const cap = findFirstElement(
              node.children,
              (e) => e.tag === "figcaption",
            );
            const fallbackAlt = cap ? renderInline(cap.children, ctx) : "";
            const rendered = renderImageElement(img, ctx, fallbackAlt);
            if (rendered) pushBlock(rendered);
          } else {
            const inner = renderBlocks(node.children, ctx, listDepth);
            if (inner) pushBlock(inner);
          }
        }
        break;
      }

      case "table": {
        flushInline();
        if (hasClass(node, "properties")) {
          break;
        }
        const tbl = renderTable(node, ctx);
        if (tbl) pushBlock(tbl);
        break;
      }

      default:
        inlineBuf.push(node);
        break;
    }
  }

  flushInline();
  let joined = "";
  for (let i = 0; i < blocks.length; i++) {
    if (i > 0) {
      const mergeOrdered = blocks[i - 1].isOrderedList && blocks[i].isOrderedList;
      joined += mergeOrdered ? "\n" : "\n\n";
    }
    joined += blocks[i].text;
  }
  return joined;
}

/** Converts a Notion HTML export page into clean Markdown. Pure TS — does not use DOMParser. */
export function notionHtmlToMarkdown(
  html: string,
  ctx: NotionConvertContext,
): string {
  const nodes = parseHtml(html);
  const body = renderBlocks(nodes, ctx, 0).trim();
  return body ? `${body}\n` : "";
}

/* ---------- Markdown export rewriting ---------- */

function computeFencedLines(lines: string[]): boolean[] {
  const inFence: boolean[] = new Array(lines.length).fill(false);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    if (fenceLen === 0) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        const marker = open[1];
        const rest = line.slice(open[0].length);
        if (marker[0] !== "`" || !rest.includes("`")) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          inFence[i] = true;
        }
      }
    } else {
      inFence[i] = true;
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
    }
  }

  return inFence;
}

function isEscaped(text: string, index: number, lineStart: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= lineStart && text[pos] === "\\") {
    backslashes++;
    pos--;
  }
  return backslashes % 2 === 1;
}

function findMatchingBackticks(
  text: string,
  from: number,
  lineEnd: number,
  tickCount: number,
): number {
  let i = from;
  while (i < lineEnd) {
    if (text[i] === "`") {
      let end = i;
      while (end < lineEnd && text[end] === "`") end++;
      if (end - i === tickCount) return end;
      i = end;
    } else {
      i++;
    }
  }
  return -1;
}

function findClosingBracket(
  text: string,
  openBracket: number,
  lineStart: number,
  lineEnd: number,
): number {
  let depth = 1;
  let i = openBracket + 1;
  while (i < lineEnd) {
    const ch = text[i];
    if (ch === "`" && !isEscaped(text, i, lineStart)) {
      let tickEnd = i;
      while (tickEnd < lineEnd && text[tickEnd] === "`") tickEnd++;
      const close = findMatchingBackticks(text, tickEnd, lineEnd, tickEnd - i);
      i = close !== -1 ? close : tickEnd;
      continue;
    }
    if (ch === "[" && !isEscaped(text, i, lineStart)) depth++;
    else if (ch === "]" && !isEscaped(text, i, lineStart)) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function parseMdDestination(
  text: string,
  openParen: number,
  lineStart: number,
  lineEnd: number,
): { rawTarget: string; closeParen: number } | null {
  let pos = openParen + 1;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) pos++;
  if (pos >= lineEnd || text[pos] === ")") return null;

  let rawTarget = "";
  if (text[pos] === "<") {
    const start = pos + 1;
    let k = start;
    let found = -1;
    while (k < lineEnd) {
      if (text[k] === "<" && !isEscaped(text, k, lineStart)) return null;
      if (text[k] === ">" && !isEscaped(text, k, lineStart)) {
        found = k;
        break;
      }
      k++;
    }
    if (found === -1) return null;
    rawTarget = text.slice(start, found).trim();
    pos = found + 1;
  } else {
    const start = pos;
    let parenDepth = 0;
    while (pos < lineEnd) {
      const ch = text[pos];
      if (ch === " " || ch === "\t") break;
      if (ch === "(" && !isEscaped(text, pos, lineStart)) parenDepth++;
      else if (ch === ")" && !isEscaped(text, pos, lineStart)) {
        if (parenDepth === 0) break;
        parenDepth--;
      }
      pos++;
    }
    if (parenDepth !== 0 || pos === start) return null;
    rawTarget = text.slice(start, pos).trim();
  }

  let wsCount = 0;
  while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) {
    pos++;
    wsCount++;
  }
  if (pos < lineEnd && text[pos] === ")") {
    return { rawTarget, closeParen: pos };
  }
  if (wsCount > 0 && pos < lineEnd) {
    const quote = text[pos];
    if (quote === '"' || quote === "'" || quote === "(") {
      const endChar = quote === "(" ? ")" : quote;
      pos++;
      let foundEnd = false;
      while (pos < lineEnd) {
        if (text[pos] === endChar && !isEscaped(text, pos, lineStart)) {
          pos++;
          foundEnd = true;
          break;
        }
        pos++;
      }
      if (!foundEnd) return null;
      while (pos < lineEnd && (text[pos] === " " || text[pos] === "\t")) pos++;
      if (pos < lineEnd && text[pos] === ")") {
        return { rawTarget, closeParen: pos };
      }
    }
  }
  return null;
}

function convertNotionAsideBlocks(markdown: string): string {
  const lines = markdown.split("\n");
  const inFence = computeFencedLines(lines);
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (inFence[i]) {
      out.push(line);
      i++;
      continue;
    }

    // Single-line <aside>...</aside>
    const single = /^[ \t]*<aside(?:\s[^>]*)?>(.*?)<\/aside>[ \t]*$/i.exec(line);
    if (single) {
      const inner = single[1].trim();
      out.push(inner ? `> ${inner}` : ">");
      i++;
      continue;
    }

    // Multi-line <aside> ... </aside>
    const open = /^[ \t]*<aside(?:\s[^>]*)?>(.*)$/i.exec(line);
    if (open) {
      let closeIdx = -1;
      let closeMatch: RegExpExecArray | null = null;
      for (let j = i + 1; j < lines.length; j++) {
        if (inFence[j]) continue;
        const cm = /^(.*?)<\/aside>[ \t]*$/i.exec(lines[j]);
        if (cm) {
          closeIdx = j;
          closeMatch = cm;
          break;
        }
      }

      if (closeIdx !== -1 && closeMatch) {
        const quotedLines: string[] = [];
        const firstRest = open[1].trim();
        if (firstRest) quotedLines.push(firstRest);
        for (let j = i + 1; j < closeIdx; j++) {
          quotedLines.push(lines[j]);
        }
        const lastBefore = closeMatch[1].trim();
        if (lastBefore) quotedLines.push(lastBefore);

        if (quotedLines.length === 0) {
          out.push(">");
        } else {
          for (const ql of quotedLines) {
            out.push(ql.length > 0 ? `> ${ql}` : ">");
          }
        }
        i = closeIdx + 1;
        continue;
      }
    }

    out.push(line);
    i++;
  }

  return out.join("\n");
}

function normalizeNotionListIndentation(markdown: string): string {
  const lines = markdown.split("\n");
  const inFence = computeFencedLines(lines);
  const spaceListRe = /^( +)((?:[-*+]|\d+[.)]) .*)$/;

  let hasNonFourMultiple = false;
  let hasIndented = false;
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const m = spaceListRe.exec(lines[i]);
    if (!m) continue;
    hasIndented = true;
    if (m[1].length % 4 !== 0) {
      hasNonFourMultiple = true;
      break;
    }
  }
  if (!hasIndented) return markdown;

  const spacesPerLevel = hasNonFourMultiple ? 2 : 4;
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const m = spaceListRe.exec(lines[i]);
    if (!m) continue;
    const spaces = m[1].length;
    const levels = Math.max(1, Math.floor(spaces / spacesPerLevel));
    lines[i] = "\t".repeat(levels) + m[2];
  }
  return lines.join("\n");
}

function listIndentLevel(ws: string): number {
  let width = 0;
  for (let i = 0; i < ws.length; i++) {
    width += ws[i] === "\t" ? 2 : 1;
  }
  return width;
}

function renumberOrderedLists(markdown: string): string {
  const lines = markdown.split("\n");
  const inFence = computeFencedLines(lines);
  const counters = new Map<number, number>();
  const orderedRe = /^([ \t]*)(\d+)([.)]) (.*)$/;
  const bulletRe = /^([ \t]*)[-*+] /;

  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) {
      counters.clear();
      continue;
    }
    const line = lines[i];
    const om = orderedRe.exec(line);
    if (om) {
      const level = listIndentLevel(om[1]);
      for (const key of counters.keys()) {
        if (key > level) counters.delete(key);
      }
      let nextNum: number;
      if (counters.has(level)) {
        nextNum = counters.get(level)! + 1;
      } else {
        const parsed = Number.parseInt(om[2], 10);
        nextNum = Number.isInteger(parsed) && parsed > 1 ? parsed : 1;
      }
      counters.set(level, nextNum);
      lines[i] = `${om[1]}${nextNum}${om[3]} ${om[4]}`;
      continue;
    }

    const bm = bulletRe.exec(line);
    if (bm) {
      const level = listIndentLevel(bm[1]);
      for (const key of counters.keys()) {
        if (key >= level) counters.delete(key);
      }
      continue;
    }

    counters.clear();
  }

  return lines.join("\n");
}

function convertNotionMarkdown(
  markdown: string,
  ctx: NotionConvertContext,
): string {
  const text = renumberOrderedLists(
    normalizeNotionListIndentation(
      convertNotionAsideBlocks(markdown.replace(/\r\n?/g, "\n")),
    ),
  );
  const lines = text.split("\n");
  const inFence = computeFencedLines(lines);
  const replacements: Array<{ from: number; to: number; value: string }> = [];

  let lineStart = 0;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const lineEnd = lineStart + rawLine.length;

    if (!inFence[lineIdx]) {
      let i = lineStart;
      while (i < lineEnd) {
        const ch = text[i];

        if (ch === "`" && !isEscaped(text, i, lineStart)) {
          let tickEnd = i;
          while (tickEnd < lineEnd && text[tickEnd] === "`") tickEnd++;
          const closeEnd = findMatchingBackticks(
            text,
            tickEnd,
            lineEnd,
            tickEnd - i,
          );
          i = closeEnd !== -1 ? closeEnd : tickEnd;
          continue;
        }

        const isImg =
          ch === "!" &&
          i + 1 < lineEnd &&
          text[i + 1] === "[" &&
          !isEscaped(text, i, lineStart);
        const isLink =
          ch === "[" &&
          !isEscaped(text, i, lineStart) &&
          !(i + 1 < lineEnd && text[i + 1] === "[");

        if (isImg || isLink) {
          const openBracket = isImg ? i + 1 : i;
          const closeBracket = findClosingBracket(
            text,
            openBracket,
            lineStart,
            lineEnd,
          );
          if (
            closeBracket !== -1 &&
            closeBracket + 1 < lineEnd &&
            text[closeBracket + 1] === "("
          ) {
            const parsed = parseMdDestination(
              text,
              closeBracket + 1,
              lineStart,
              lineEnd,
            );
            if (parsed !== null) {
              const label = text.slice(openBracket + 1, closeBracket);
              const rawTarget = parsed.rawTarget;
              let replacement: string | null = null;

              if (isImg) {
                if (!EXTERNAL_SCHEME_RE.test(rawTarget) && !rawTarget.startsWith("#")) {
                  const saved = ctx.importAsset(rawTarget);
                  if (saved !== null) {
                    replacement = formatImageMarkdown(ctx.pagePath, saved, label);
                  }
                }
              } else {
                const pageTarget = ctx.resolvePageLink(rawTarget);
                if (pageTarget !== null) {
                  replacement = formatResolvedPageLink(pageTarget, label);
                } else if (
                  !EXTERNAL_SCHEME_RE.test(rawTarget) &&
                  !rawTarget.startsWith("#")
                ) {
                  const saved = ctx.importAsset(rawTarget);
                  if (saved !== null) {
                    replacement = formatAttachmentMarkdown(
                      ctx.pagePath,
                      saved,
                      label || saved,
                    );
                  }
                }
              }

              if (replacement !== null) {
                replacements.push({
                  from: i,
                  to: parsed.closeParen + 1,
                  value: replacement,
                });
              }
              i = parsed.closeParen + 1;
              continue;
            }
          }
        }

        i++;
      }
    }

    lineStart += rawLine.length + 1;
  }

  if (replacements.length === 0) return text;

  let out = "";
  let pos = 0;
  for (const rep of replacements) {
    if (rep.from < pos) continue;
    out += text.slice(pos, rep.from) + rep.value;
    pos = rep.to;
  }
  return out + text.slice(pos);
}

/* ---------- Zip extraction, tree building & orchestration ---------- */

function isJunkZipPath(normalized: string): boolean {
  if (normalized.startsWith("__MACOSX/") || normalized === "__MACOSX") {
    return true;
  }
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  return base === ".DS_Store" || base === "Thumbs.db";
}

function normalizeZipPath(raw: string): { ok: true; path: string } | { ok: false } {
  if (raw.includes("\0")) return { ok: false };
  let p = raw.replace(/\\/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  p = p.replace(/^\/+/, "");
  if (!p) return { ok: false };

  const segs = p.split("/");
  for (const seg of segs) {
    if (!seg || seg === "." || seg === "..") {
      return { ok: false };
    }
  }
  return { ok: true, path: segs.join("/") };
}

function extractZipEntries(
  zipBytes: Uint8Array,
  warnings: NotionImportWarning[],
): Map<string, Uint8Array> {
  const entries = new Map<string, Uint8Array>();
  let totalBytes = 0;

  const unpack = (bytes: Uint8Array, prefix: string, depth: number) => {
    let rawMap: Record<string, Uint8Array>;
    try {
      rawMap = unzipSync(bytes);
    } catch {
      throw new Error("Couldn't read the Notion export zip file.");
    }

    for (const [rawName, data] of Object.entries(rawMap)) {
      if (rawName.endsWith("/") || rawName.endsWith("\\")) {
        continue;
      }

      const norm = normalizeZipPath(rawName);
      if (!norm.ok) {
        warnings.push({
          sourcePath: rawName,
          reason: "invalid-zip-entry",
          message: `Skipped unsafe zip entry: ${rawName}`,
        });
        continue;
      }

      if (isJunkZipPath(norm.path)) {
        continue;
      }

      totalBytes += data.byteLength;
      if (totalBytes > MAX_EXTRACTED_BYTES) {
        throw new Error(
          "Notion export is too large to unpack (exceeds 250 MB limit).",
        );
      }

      const fullPath = prefix ? `${prefix}/${norm.path}` : norm.path;
      const isTopLevelZip =
        !norm.path.includes("/") &&
        norm.path.toLowerCase().endsWith(".zip") &&
        depth < MAX_NESTED_ZIP_DEPTH;

      if (isTopLevelZip) {
        let nestedMap: Record<string, Uint8Array> | null = null;
        try {
          nestedMap = unzipSync(data);
        } catch {
          nestedMap = null;
        }

        const hasExportContent =
          nestedMap !== null &&
          Object.keys(nestedMap).some((nestedRaw) => {
            if (nestedRaw.endsWith("/") || nestedRaw.endsWith("\\")) return false;
            const nestedNorm = normalizeZipPath(nestedRaw);
            if (!nestedNorm.ok || isJunkZipPath(nestedNorm.path)) return false;
            const lower = nestedNorm.path.toLowerCase();
            return (
              lower.endsWith(".html") ||
              lower.endsWith(".htm") ||
              lower.endsWith(".md") ||
              lower.endsWith(".zip")
            );
          });

        if (hasExportContent) {
          const slash = fullPath.lastIndexOf("/");
          const nestedPrefix = slash === -1 ? "" : fullPath.slice(0, slash);
          unpack(data, nestedPrefix, depth + 1);
        } else {
          entries.set(fullPath, data);
        }
      } else {
        entries.set(fullPath, data);
      }
    }
  };

  unpack(zipBytes, "", 0);
  return entries;
}

function unwrapSingleRoot(entries: Map<string, Uint8Array>): Map<string, Uint8Array> {
  let current = entries;
  while (current.size > 0) {
    let commonRoot: string | null = null;
    let canUnwrap = true;
    for (const key of current.keys()) {
      const slash = key.indexOf("/");
      if (slash === -1) {
        canUnwrap = false;
        break;
      }
      const first = key.slice(0, slash);
      if (commonRoot === null) {
        commonRoot = first;
      } else if (commonRoot !== first) {
        canUnwrap = false;
        break;
      }
    }
    if (!canUnwrap || commonRoot === null) break;

    const next = new Map<string, Uint8Array>();
    const stripLen = commonRoot.length + 1;
    for (const [key, val] of current.entries()) {
      next.set(key.slice(stripLen), val);
    }
    current = next;
  }
  return current;
}

function resolveZipRelative(baseDir: string, rawHref: string): string | null {
  let target = rawHref.trim();
  if (!target) return null;
  const qh = target.search(/[?#]/);
  if (qh !== -1) target = target.slice(0, qh);
  if (!target) return null;

  target = target.replace(/\\/g, "/");
  const baseSegs = baseDir ? baseDir.split("/") : [];
  const rawSegs = target.split("/");
  const stack = target.startsWith("/") ? [] : [...baseSegs];

  for (const rawSeg of rawSegs) {
    if (!rawSeg || rawSeg === ".") continue;
    let seg: string;
    try {
      seg = decodeURIComponent(rawSeg);
    } catch {
      seg = rawSeg;
    }
    if (seg === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else if (seg && seg !== ".") {
      stack.push(seg);
    }
  }

  return stack.length > 0 ? stack.join("/") : null;
}

interface DiscoveredPage {
  zipPath: string;
  zipDir: string;
  stem: string;
  ext: ".html" | ".md";
  notionId: string | null;
  uniqueTitle: string;
  destPagePath: string;
}

function uniqueSiblingName(desired: string, taken: string[]): string {
  if (findClash(desired, taken) === null) return desired;
  for (let n = 2; ; n++) {
    const candidate = `${desired} (${n})`;
    if (findClash(candidate, taken) === null) return candidate;
  }
}

/** Extracts a Notion `.zip` (HTML or Markdown, including nested zip-inside-zip) and writes the imported
 *  pages and assets into a fresh top-level folder under `opts.fs`. */
export async function importNotionZip(
  opts: NotionImportOptions,
): Promise<NotionImportResult> {
  const warnings: NotionImportWarning[] = [];

  opts.onProgress?.({ phase: "extracting", done: 0, total: 1 });
  const rawEntries = extractZipEntries(opts.zipBytes, warnings);
  const entries = unwrapSingleRoot(rawEntries);
  opts.onProgress?.({ phase: "extracting", done: 1, total: 1 });

  const entriesByLower = new Map<string, { path: string; bytes: Uint8Array }>();
  for (const [p, bytes] of entries.entries()) {
    entriesByLower.set(p.normalize("NFC").toLowerCase(), { path: p, bytes });
  }

  // Choose unique top-level destination folder
  const existingTop = await listSiblingNames(opts.fs, "");
  const desiredRoot = cleanImportedTitle(
    opts.rootFolderName ?? "Imported from Notion",
  );
  const rootPath = uniqueSiblingName(desiredRoot, existingTop);

  // Index all .html and .md pages by their parent zip directory
  const pagesByZipDir = new Map<
    string,
    Array<{ zipPath: string; stem: string; ext: ".html" | ".md" }>
  >();
  const dirsWithPages = new Set<string>();

  for (const zipPath of entries.keys()) {
    const lower = zipPath.toLowerCase();
    const isHtml = lower.endsWith(".html") || lower.endsWith(".htm");
    const isMd = lower.endsWith(".md");
    if (!isHtml && !isMd) continue;

    const slash = zipPath.lastIndexOf("/");
    const zipDir = slash === -1 ? "" : zipPath.slice(0, slash);
    const fileName = slash === -1 ? zipPath : zipPath.slice(slash + 1);
    const dot = fileName.lastIndexOf(".");
    const stem = fileName.slice(0, dot);
    const ext: ".html" | ".md" = isHtml ? ".html" : ".md";

    let list = pagesByZipDir.get(zipDir);
    if (!list) {
      list = [];
      pagesByZipDir.set(zipDir, list);
    }
    list.push({ zipPath, stem, ext });

    // Mark zipDir and all ancestors as containing pages
    let cur = zipDir;
    while (cur !== "") {
      dirsWithPages.add(cur);
      const prevSlash = cur.lastIndexOf("/");
      cur = prevSlash === -1 ? "" : cur.slice(0, prevSlash);
    }
    dirsWithPages.add("");
  }

  // Index immediate child directories that contain pages
  const childDirsByParent = new Map<string, string[]>();
  for (const dir of dirsWithPages) {
    if (dir === "") continue;
    const slash = dir.lastIndexOf("/");
    const parent = slash === -1 ? "" : dir.slice(0, slash);
    const name = slash === -1 ? dir : dir.slice(slash + 1);
    let children = childDirsByParent.get(parent);
    if (!children) {
      children = [];
      childDirsByParent.set(parent, children);
    }
    children.push(name);
  }

  const discoveredPages: DiscoveredPage[] = [];
  const folderOnlyPages: string[] = [];
  const pageByZipPath = new Map<string, string>();
  const pageByNotionId = new Map<string, string>();

  const walkDir = (zipDir: string, destParent: string) => {
    const rawPages = [...(pagesByZipDir.get(zipDir) ?? [])].sort((a, b) =>
      a.zipPath.localeCompare(b.zipPath),
    );
    const takenNames: string[] = [];
    const localPages: DiscoveredPage[] = [];

    for (const rp of rawPages) {
      const { title, notionId } = stripNotionId(rp.stem);
      const cleaned = cleanImportedTitle(title);
      const uniqueTitle = uniqueSiblingName(cleaned, takenNames);
      takenNames.push(uniqueTitle);
      const destPagePath = `${destParent}/${uniqueTitle}`;
      const page: DiscoveredPage = {
        zipPath: rp.zipPath,
        zipDir,
        stem: rp.stem,
        ext: rp.ext,
        notionId,
        uniqueTitle,
        destPagePath,
      };
      localPages.push(page);
      discoveredPages.push(page);
      pageByZipPath.set(rp.zipPath.normalize("NFC").toLowerCase(), destPagePath);
      if (notionId && !pageByNotionId.has(notionId)) {
        pageByNotionId.set(notionId, destPagePath);
      }
    }

    const subDirs = [...(childDirsByParent.get(zipDir) ?? [])].sort((a, b) =>
      a.localeCompare(b),
    );
    for (const subName of subDirs) {
      const subZipDir = zipDir === "" ? subName : `${zipDir}/${subName}`;
      const { title: subTitle, notionId: subId } = stripNotionId(subName);
      const subCleaned = cleanImportedTitle(subTitle);

      const matched =
        localPages.find(
          (p) =>
            p.stem.normalize("NFC").toLowerCase() ===
            subName.normalize("NFC").toLowerCase(),
        ) ??
        (subId ? localPages.find((p) => p.notionId === subId) : undefined) ??
        localPages.find(
          (p) =>
            p.uniqueTitle.normalize("NFC").toLowerCase() ===
            subCleaned.normalize("NFC").toLowerCase(),
        );

      if (matched) {
        walkDir(subZipDir, matched.destPagePath);
      } else {
        const uniqueFolder = uniqueSiblingName(subCleaned, takenNames);
        takenNames.push(uniqueFolder);
        const folderDest = `${destParent}/${uniqueFolder}`;
        folderOnlyPages.push(folderDest);
        walkDir(subZipDir, folderDest);
      }
    }
  };

  walkDir("", rootPath);

  // Create root page and any intermediate folder-only pages
  await opts.fs.writeText(mdPath(rootPath), "");
  for (const fp of folderOnlyPages) {
    await opts.fs.writeText(mdPath(fp), "");
  }

  let imagesImported = 0;
  let attachmentsImported = 0;
  const totalPages = discoveredPages.length;

  for (let idx = 0; idx < discoveredPages.length; idx++) {
    const page = discoveredPages[idx];
    opts.onProgress?.({
      phase: "importing",
      done: idx,
      total: totalPages,
      currentPage: page.destPagePath,
    });

    const usedAssetNames: string[] = [];
    const importedByZipAsset = new Map<string, string>();
    const assetsToWrite: Array<{
      destPath: string;
      bytes: Uint8Array;
      isImage: boolean;
    }> = [];

    const resolvePageLink = (href: string): string | null => {
      const trimmed = href.trim();
      if (!trimmed) return null;

      const notionUrlMatch = NOTION_URL_ID_RE.exec(trimmed);
      if (notionUrlMatch) {
        return pageByNotionId.get(notionUrlMatch[1].toLowerCase()) ?? null;
      }
      if (EXTERNAL_SCHEME_RE.test(trimmed) || trimmed.startsWith("#")) {
        return null;
      }

      const resolved = resolveZipRelative(page.zipDir, trimmed);
      if (!resolved) return null;

      const byPath = pageByZipPath.get(resolved.normalize("NFC").toLowerCase());
      if (byPath) return byPath;

      // Fallback: match by Notion 32-hex ID in the linked filename stem
      const base = resolved.slice(resolved.lastIndexOf("/") + 1);
      const dot = base.lastIndexOf(".");
      const stem = dot > 0 ? base.slice(0, dot) : base;
      const { notionId } = stripNotionId(stem);
      if (notionId) {
        return pageByNotionId.get(notionId) ?? null;
      }
      return null;
    };

    const importAsset = (src: string): string | null => {
      const trimmed = src.trim();
      if (!trimmed || EXTERNAL_SCHEME_RE.test(trimmed) || trimmed.startsWith("#")) {
        return null;
      }

      const resolved = resolveZipRelative(page.zipDir, trimmed);
      if (!resolved) {
        warnings.push({
          sourcePath: trimmed,
          reason: "missing-asset",
          message: `Asset not found in export: ${trimmed}`,
        });
        return null;
      }

      const entry =
        entries.has(resolved)
          ? { path: resolved, bytes: entries.get(resolved)! }
          : entriesByLower.get(resolved.normalize("NFC").toLowerCase());

      if (!entry) {
        warnings.push({
          sourcePath: trimmed,
          reason: "missing-asset",
          message: `Asset not found in export: ${trimmed}`,
        });
        return null;
      }

      const already = importedByZipAsset.get(entry.path);
      if (already) return already;

      if (entry.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
        warnings.push({
          sourcePath: entry.path,
          reason: "too-large",
          message: `Skipped oversized asset (> 10 MB): ${entry.path}`,
        });
        return null;
      }

      const rawFileName = entry.path.slice(entry.path.lastIndexOf("/") + 1);
      const cleaned = cleanAssetFileName(rawFileName, "attachment");
      const unique = uniqueAssetName(cleaned, usedAssetNames);
      usedAssetNames.push(unique);
      importedByZipAsset.set(entry.path, unique);

      assetsToWrite.push({
        destPath: `${pageAssetsDir(page.destPagePath)}/${unique}`,
        bytes: entry.bytes,
        isImage: isImageFileName(unique),
      });
      return unique;
    };

    const ctx: NotionConvertContext = {
      pagePath: page.destPagePath,
      resolvePageLink,
      importAsset,
    };

    const rawText = textDecoder.decode(entries.get(page.zipPath)!);
    const md =
      page.ext === ".html"
        ? notionHtmlToMarkdown(rawText, ctx)
        : convertNotionMarkdown(rawText, ctx);

    await opts.fs.writeText(mdPath(page.destPagePath), md);
    for (const asset of assetsToWrite) {
      if (!opts.fs.writeBytes) {
        throw new Error("FileSystem does not support binary writes.");
      }
      await opts.fs.writeBytes(asset.destPath, asset.bytes);
      if (asset.isImage) imagesImported += 1;
      else attachmentsImported += 1;
    }
  }

  opts.onProgress?.({
    phase: "importing",
    done: totalPages,
    total: totalPages,
  });

  return {
    rootPath,
    pagesImported: totalPages,
    imagesImported,
    attachmentsImported,
    warnings,
  };
}
