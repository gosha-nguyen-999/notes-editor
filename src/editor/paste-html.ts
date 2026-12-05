export type HtmlNode =
  | { type: "text"; text: string }
  | {
      type: "element";
      tag: string;
      attrs: Record<string, string>;
      children: HtmlNode[];
    };

const DROPPED_TAGS = new Set([
  "script",
  "style",
  "img",
  "svg",
  "noscript",
  "template",
  "head",
  "meta",
  "link",
  "title",
]);

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "ul",
]);

interface StyleFlags {
  bold: boolean;
  italic: boolean;
  strike: boolean;
}

function parseStyleAttr(style: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!style) return map;
  for (const part of style.split(";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim().toLowerCase();
    if (prop) map.set(prop, val);
  }
  return map;
}

function resolveInlineStyles(
  tag: string,
  attrs: Record<string, string>,
): StyleFlags {
  const styles = parseStyleAttr(attrs.style);

  let bold = tag === "b" || tag === "strong";
  const fw = styles.get("font-weight");
  if (fw !== undefined) {
    if (fw === "normal" || fw === "lighter") {
      bold = false;
    } else if (fw === "bold" || fw === "bolder") {
      bold = true;
    } else {
      const num = Number.parseInt(fw, 10);
      if (!Number.isNaN(num)) {
        bold = num >= 600;
      }
    }
  }

  let italic = tag === "i" || tag === "em";
  const fs = styles.get("font-style");
  if (fs !== undefined) {
    if (fs === "normal") {
      italic = false;
    } else if (fs === "italic" || fs === "oblique") {
      italic = true;
    }
  }

  let strike = tag === "del" || tag === "s" || tag === "strike";
  const td =
    styles.get("text-decoration-line") ?? styles.get("text-decoration");
  if (td !== undefined) {
    if (td.includes("line-through")) {
      strike = true;
    } else if (td === "none") {
      strike = false;
    }
  }

  return { bold, italic, strike };
}

function escapeMarkdownText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\*/g, "\\*")
    .replace(/`/g, "\\`")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

function collapseInlineWhitespace(text: string): string {
  return text.replace(/[\s\u00A0]+/g, " ");
}

function wrapWithMark(content: string, mark: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
  if (!match) return content;
  const [, leading, core, trailing] = match;
  if (core.length === 0) return content;
  return `${leading}${mark}${core}${mark}${trailing}`;
}

function formatInlineCode(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n").replace(/\n/g, " ");
  if (normalized.length === 0) return "";
  let longest = 0;
  for (const m of normalized.matchAll(/`+/g)) {
    if (m[0].length > longest) longest = m[0].length;
  }
  const fence = "`".repeat(longest + 1);
  const needsPad =
    normalized.startsWith("`") ||
    normalized.endsWith("`") ||
    (normalized.startsWith(" ") &&
      normalized.endsWith(" ") &&
      normalized.trim().length > 0);
  return needsPad ? `${fence} ${normalized} ${fence}` : `${fence}${normalized}${fence}`;
}

function extractRawText(nodes: readonly HtmlNode[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") {
      out += node.text;
    } else if (!DROPPED_TAGS.has(node.tag)) {
      if (node.tag === "br") {
        out += "\n";
      } else {
        out += extractRawText(node.children);
      }
    }
  }
  return out;
}

function hasBlockDescendant(nodes: readonly HtmlNode[]): boolean {
  for (const node of nodes) {
    if (node.type !== "element") continue;
    if (DROPPED_TAGS.has(node.tag)) continue;
    if (BLOCK_TAGS.has(node.tag)) return true;
    if (hasBlockDescendant(node.children)) return true;
  }
  return false;
}

function normalizeInlineResult(text: string): string {
  // Collapse horizontal space runs per line while preserving explicit \n from <br>
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isAllowedLinkHref(href: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(href.trim());
}

function escapeLinkUrl(url: string): string {
  return url
    .trim()
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
}

function renderInlineNodes(nodes: readonly HtmlNode[]): string {
  let out = "";
  for (const node of nodes) {
    out += renderInlineNode(node);
  }
  return out;
}

function renderInlineNode(node: HtmlNode): string {
  if (node.type === "text") {
    return escapeMarkdownText(collapseInlineWhitespace(node.text));
  }

  const tag = node.tag;
  if (DROPPED_TAGS.has(tag)) return "";
  if (tag === "br") return "\n";
  if (tag === "input") return "";
  if (tag === "code") {
    return formatInlineCode(extractRawText(node.children));
  }

  let content = renderInlineNodes(node.children);

  if (tag === "a") {
    const href = (node.attrs.href ?? "").trim();
    if (isAllowedLinkHref(href)) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
      if (m && m[2].length > 0) {
        content = `${m[1]}[${m[2]}](${escapeLinkUrl(href)})${m[3]}`;
      }
    }
  }

  const flags = resolveInlineStyles(tag, node.attrs);
  if (flags.strike) content = wrapWithMark(content, "~~");
  if (flags.italic) content = wrapWithMark(content, "*");
  if (flags.bold) content = wrapWithMark(content, "**");

  return content;
}

function renderCodeBlock(nodes: readonly HtmlNode[]): string {
  const raw = extractRawText(nodes)
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "");
  let longest = 2;
  for (const m of raw.matchAll(/`{3,}/g)) {
    if (m[0].length > longest) longest = m[0].length;
  }
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}\n${raw}\n${fence}`;
}

function extractLeadingCheckbox(
  children: readonly HtmlNode[],
): { checked: boolean; rest: HtmlNode[] } | null {
  let i = 0;
  while (i < children.length) {
    const cur = children[i];
    if (cur.type === "text" && cur.text.trim() === "") {
      i++;
    } else {
      break;
    }
  }
  if (i >= children.length) return null;
  const first = children[i];
  if (first.type !== "element") return null;

  if (
    first.tag === "input" &&
    (first.attrs.type ?? "").toLowerCase() === "checkbox"
  ) {
    const checked =
      "checked" in first.attrs &&
      first.attrs.checked.toLowerCase() !== "false";
    return { checked, rest: children.slice(i + 1) };
  }

  if (first.tag === "p" || first.tag === "label" || first.tag === "span") {
    const inner = extractLeadingCheckbox(first.children);
    if (inner) {
      const updatedFirst: HtmlNode = {
        ...first,
        children: inner.rest,
      };
      return {
        checked: inner.checked,
        rest: [updatedFirst, ...children.slice(i + 1)],
      };
    }
  }

  return null;
}

function renderList(
  listEl: Extract<HtmlNode, { type: "element" }>,
  depth: number,
): string {
  const ordered = listEl.tag === "ol";
  const parsedStart = Number.parseInt(listEl.attrs.start ?? "1", 10);
  let num = Number.isNaN(parsedStart) ? 1 : parsedStart;
  const lines: string[] = [];

  for (const child of listEl.children) {
    if (child.type !== "element") continue;
    if (child.tag === "li") {
      const itemLines = renderListItem(child, ordered, num, depth);
      if (itemLines.length > 0) {
        lines.push(...itemLines);
        if (ordered) num++;
      }
    } else if (child.tag === "ul" || child.tag === "ol") {
      const nested = renderList(child, depth + 1);
      if (nested) lines.push(nested);
    }
  }

  return lines.join("\n");
}

function renderListItem(
  li: Extract<HtmlNode, { type: "element" }>,
  ordered: boolean,
  num: number,
  depth: number,
): string[] {
  const indent = "  ".repeat(depth);
  const checkbox = extractLeadingCheckbox(li.children);
  const contentChildren = checkbox ? checkbox.rest : li.children;

  let marker: string;
  if (checkbox) {
    marker = checkbox.checked ? "- [x] " : "- [ ] ";
  } else if (li.attrs["aria-checked"] === "true") {
    marker = "- [x] ";
  } else if (li.attrs["aria-checked"] === "false") {
    marker = "- [ ] ";
  } else if (ordered) {
    marker = `${num}. `;
  } else {
    marker = "- ";
  }

  const ownNodes: HtmlNode[] = [];
  const nestedLists: Extract<HtmlNode, { type: "element" }>[] = [];

  for (const child of contentChildren) {
    if (child.type === "element" && (child.tag === "ul" || child.tag === "ol")) {
      nestedLists.push(child);
    } else {
      ownNodes.push(child);
    }
  }

  const ownText = renderBlocks(ownNodes).join("\n");
  const lines: string[] = [];

  if (ownText.length > 0) {
    const split = ownText.split("\n");
    lines.push(`${indent}${marker}${split[0]}`);
    for (let i = 1; i < split.length; i++) {
      lines.push(split[i] ? `${indent}  ${split[i]}` : "");
    }
  } else if (nestedLists.length > 0 || checkbox) {
    lines.push(`${indent}${marker.trimEnd()}`);
  }

  for (const nested of nestedLists) {
    const nestedMd = renderList(nested, depth + 1);
    if (nestedMd) {
      lines.push(nestedMd);
    }
  }

  return lines;
}

function collectTableRows(
  nodes: readonly HtmlNode[],
  rows: Extract<HtmlNode, { type: "element" }>[],
): void {
  for (const node of nodes) {
    if (node.type !== "element") continue;
    if (DROPPED_TAGS.has(node.tag)) continue;
    if (node.tag === "tr") {
      rows.push(node);
    } else if (
      node.tag === "thead" ||
      node.tag === "tbody" ||
      node.tag === "tfoot"
    ) {
      collectTableRows(node.children, rows);
    }
  }
}

function renderTable(tableEl: Extract<HtmlNode, { type: "element" }>): string {
  const rows: Extract<HtmlNode, { type: "element" }>[] = [];
  collectTableRows(tableEl.children, rows);

  const outRows: string[] = [];
  for (const row of rows) {
    const cells: string[] = [];
    for (const cell of row.children) {
      if (cell.type !== "element") continue;
      if (cell.tag !== "td" && cell.tag !== "th") continue;
      const cellText = renderBlocks(cell.children)
        .join(" ")
        .replace(/\n+/g, " ")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
      cells.push(cellText);
    }
    if (cells.some((c) => c.length > 0)) {
      outRows.push(cells.join(" | "));
    }
  }

  return outRows.join("\n");
}

function renderBlocks(nodes: readonly HtmlNode[]): string[] {
  const blocks: string[] = [];
  let inlineBuf: HtmlNode[] = [];

  const flushInline = () => {
    if (inlineBuf.length === 0) return;
    const text = normalizeInlineResult(renderInlineNodes(inlineBuf));
    inlineBuf = [];
    if (text.length > 0) {
      blocks.push(text);
    }
  };

  for (const node of nodes) {
    if (node.type === "text") {
      inlineBuf.push(node);
      continue;
    }

    const tag = node.tag;
    if (DROPPED_TAGS.has(tag)) {
      continue;
    }

    if (tag === "hr") {
      flushInline();
      blocks.push("---");
      continue;
    }

    if (tag === "pre") {
      flushInline();
      const cb = renderCodeBlock(node.children);
      if (cb.length > 0) blocks.push(cb);
      continue;
    }

    if (/^h[1-6]$/.test(tag)) {
      flushInline();
      const level = Number(tag[1]);
      const headingText = normalizeInlineResult(
        renderInlineNodes(node.children),
      )
        .replace(/\n+/g, " ")
        .trim();
      if (headingText.length > 0) {
        blocks.push(`${"#".repeat(level)} ${headingText}`);
      }
      continue;
    }

    if (tag === "ul" || tag === "ol") {
      flushInline();
      const listMd = renderList(node, 0);
      if (listMd.length > 0) blocks.push(listMd);
      continue;
    }

    if (tag === "blockquote") {
      flushInline();
      const inner = renderBlocks(node.children).join("\n\n");
      if (inner.length > 0) {
        const quoted = inner
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
        blocks.push(quoted);
      }
      continue;
    }

    if (tag === "table") {
      flushInline();
      const tableMd = renderTable(node);
      if (tableMd.length > 0) blocks.push(tableMd);
      continue;
    }

    if (BLOCK_TAGS.has(tag)) {
      flushInline();
      const innerBlocks = renderBlocks(node.children);
      blocks.push(...innerBlocks);
      continue;
    }

    // Inline wrapper element containing block descendants (e.g. Google Docs <b style="font-weight:normal"> or <span><div>...</div></span>)
    if (hasBlockDescendant(node.children)) {
      flushInline();
      const innerBlocks = renderBlocks(node.children);
      blocks.push(...innerBlocks);
      continue;
    }

    inlineBuf.push(node);
  }

  flushInline();
  return blocks;
}

export function htmlToMarkdown(nodes: HtmlNode[]): string {
  const blocks = renderBlocks(nodes);
  return blocks.join("\n\n").trim();
}
