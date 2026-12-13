import { markdownLanguage } from "@codemirror/lang-markdown";
import type { SyntaxNode } from "@lezer/common";
import { findPageLinks, type PageLink } from "../core/page-links";
import { imageFormattedFallback } from "./images-editor";
import { hrefOf, isBlockedLink } from "./links";
import { findToggles } from "./toggles";

export interface FormattedCopy {
  html: string;
  text: string;
}

const parser = markdownLanguage.parser;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

function plainToHtmlLines(raw: string): string {
  return escapeHtml(raw).replace(/\n/g, "<br>");
}

function collectChildren(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    out.push(child);
  }
  return out;
}

function renderInlineRange(
  src: string,
  node: SyntaxNode,
  from: number,
  to: number,
  insideLink = false,
  pageLinks: readonly PageLink[] = [],
): FormattedCopy {
  if (from >= to) {
    return { html: "", text: "" };
  }

  let html = "";
  let text = "";
  let pos = from;

  // Find the first page link that could start at or after `from`
  let linkIdx = 0;
  while (linkIdx < pageLinks.length && pageLinks[linkIdx].from < from) {
    linkIdx++;
  }

  const flushPageLinksBefore = (limit: number, includeAtLimit: boolean) => {
    while (linkIdx < pageLinks.length) {
      const link = pageLinks[linkIdx];
      if (link.from < pos) {
        linkIdx++;
        continue;
      }
      if (link.to > to) {
        break;
      }
      if (includeAtLimit ? link.from > limit : link.from >= limit) {
        break;
      }
      if (link.from > pos) {
        const gap = src.slice(pos, link.from);
        html += plainToHtmlLines(gap);
        text += gap;
      }
      html += escapeHtml(link.displayText);
      text += link.displayText;
      pos = link.to;
      linkIdx++;
    }
  };

  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to <= from) continue;
    if (child.from >= to) break;

    const cFrom = Math.max(child.from, from);
    const cTo = Math.min(child.to, to);

    if (cTo <= pos) {
      continue;
    }

    flushPageLinksBefore(cFrom, true);

    if (cTo <= pos) {
      continue;
    }

    const effFrom = Math.max(cFrom, pos);
    if (effFrom > pos) {
      const gap = src.slice(pos, effFrom);
      html += plainToHtmlLines(gap);
      text += gap;
    }

    if (child.name === "QuoteMark") {
      pos = cTo;
      if (pos < to && src[pos] === " ") {
        pos += 1;
      }
      continue;
    }

    const rendered = renderInlineNode(
      src,
      child,
      effFrom,
      cTo,
      insideLink,
      pageLinks,
    );
    html += rendered.html;
    text += rendered.text;
    pos = cTo;
  }

  flushPageLinksBefore(to, false);

  if (pos < to) {
    const tail = src.slice(pos, to);
    html += plainToHtmlLines(tail);
    text += tail;
  }

  return { html, text };
}

function renderInlineNode(
  src: string,
  node: SyntaxNode,
  from: number,
  to: number,
  insideLink = false,
  pageLinks: readonly PageLink[] = [],
): FormattedCopy {
  switch (node.name) {
    case "QuoteMark":
    case "HeaderMark":
    case "ListMark":
    case "EmphasisMark":
    case "StrikethroughMark":
    case "TaskMarker":
      return { html: "", text: "" };

    case "Task": {
      let start = from;
      const marker = node.getChild("TaskMarker");
      if (marker && marker.to > start) {
        start = marker.to;
        if (src[start] === " " || src[start] === "\t") {
          start += 1;
        }
      }
      return renderInlineRange(src, node, start, to, insideLink, pageLinks);
    }

    case "StrongEmphasis": {
      const inner = renderInlineRange(src, node, from, to, insideLink, pageLinks);
      return { html: `<strong>${inner.html}</strong>`, text: inner.text };
    }

    case "Emphasis": {
      const inner = renderInlineRange(src, node, from, to, insideLink, pageLinks);
      return { html: `<em>${inner.html}</em>`, text: inner.text };
    }

    case "Strikethrough": {
      const inner = renderInlineRange(src, node, from, to, insideLink, pageLinks);
      return { html: `<s>${inner.html}</s>`, text: inner.text };
    }

    case "InlineCode": {
      const children = collectChildren(node);
      const marks = children.filter((c) => c.name === "CodeMark");
      let code: string;
      if (marks.length >= 2) {
        code = src.slice(marks[0].to, marks[marks.length - 1].from);
      } else {
        code = src.slice(from, to).replace(/^`+|`+$/g, "");
      }
      code = code.replace(/\n/g, " ");
      if (
        code.length >= 2 &&
        code.startsWith(" ") &&
        code.endsWith(" ") &&
        code.trim().length > 0
      ) {
        code = code.slice(1, -1);
      }
      return { html: `<code>${escapeHtml(code)}</code>`, text: code };
    }

    case "Escape": {
      const raw = src.slice(from, to);
      const ch = raw.length >= 2 && raw[0] === "\\" ? raw.slice(1) : raw;
      return { html: escapeHtml(ch), text: ch };
    }

    case "HardBreak":
      return { html: "<br>", text: "\n" };

    case "Image": {
      let openBracketEnd = -1;
      let closeBracketStart = -1;
      let urlNode: SyntaxNode | null = null;
      let hasLinkLabel = false;

      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "LinkLabel") {
          hasLinkLabel = true;
        } else if (child.name === "URL") {
          urlNode = child;
        } else if (child.name === "LinkMark") {
          const mark = src.slice(child.from, child.to);
          if ((mark === "![" || mark === "[") && openBracketEnd === -1) {
            openBracketEnd = child.to;
          } else if (mark === "]" && closeBracketStart === -1) {
            closeBracketStart = child.from;
          }
        }
      }

      if (
        !hasLinkLabel &&
        urlNode &&
        openBracketEnd !== -1 &&
        closeBracketStart !== -1 &&
        closeBracketStart >= openBracketEnd
      ) {
        let rawUrl = src.slice(urlNode.from, urlNode.to).trim();
        if (rawUrl.startsWith("<") && rawUrl.endsWith(">")) {
          rawUrl = rawUrl.slice(1, -1).trim();
        }
        const alt = src.slice(openBracketEnd, closeBracketStart);
        const label = imageFormattedFallback(alt, rawUrl);
        return { html: escapeHtml(label), text: label };
      }

      const raw = src.slice(from, to);
      return { html: plainToHtmlLines(raw), text: raw };
    }

    case "Link": {
      let openBracketEnd = -1;
      let closeBracketStart = -1;
      let urlNode: SyntaxNode | null = null;
      let hasLinkLabel = false;

      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "LinkLabel") {
          hasLinkLabel = true;
        } else if (child.name === "URL") {
          urlNode = child;
        } else if (child.name === "LinkMark") {
          const mark = src.slice(child.from, child.to);
          if (mark === "[" && openBracketEnd === -1) {
            openBracketEnd = child.to;
          } else if (mark === "]" && closeBracketStart === -1) {
            closeBracketStart = child.from;
          }
        }
      }

      if (
        !hasLinkLabel &&
        urlNode &&
        openBracketEnd !== -1 &&
        closeBracketStart !== -1 &&
        closeBracketStart >= openBracketEnd
      ) {
        let rawUrl = src.slice(urlNode.from, urlNode.to);
        if (rawUrl.startsWith("<") && rawUrl.endsWith(">")) {
          rawUrl = rawUrl.slice(1, -1);
        }
        const label = renderInlineRange(
          src,
          node,
          openBracketEnd,
          closeBracketStart,
          true,
          pageLinks,
        );
        const href = hrefOf(rawUrl);
        if (isBlockedLink(href) || insideLink) {
          return label;
        }
        const plain =
          label.text === rawUrl.trim() || label.text === href
            ? label.text
            : `${label.text} (${href})`;
        return {
          html: `<a href="${escapeAttr(href)}">${label.html}</a>`,
          text: plain,
        };
      }

      const raw = src.slice(from, to);
      return { html: plainToHtmlLines(raw), text: raw };
    }

    case "Autolink": {
      const urlNode = node.getChild("URL");
      if (urlNode) {
        const rawUrl = src.slice(urlNode.from, urlNode.to);
        const href = hrefOf(rawUrl);
        if (isBlockedLink(href) || insideLink) {
          return { html: escapeHtml(rawUrl), text: rawUrl };
        }
        return {
          html: `<a href="${escapeAttr(href)}">${escapeHtml(rawUrl)}</a>`,
          text: rawUrl,
        };
      }
      const raw = src.slice(from, to);
      return { html: plainToHtmlLines(raw), text: raw };
    }

    case "URL": {
      const rawUrl = src.slice(from, to);
      const href = hrefOf(rawUrl);
      if (isBlockedLink(href) || insideLink) {
        return { html: escapeHtml(rawUrl), text: rawUrl };
      }
      return {
        html: `<a href="${escapeAttr(href)}">${escapeHtml(rawUrl)}</a>`,
        text: rawUrl,
      };
    }

    case "HTMLTag":
    case "Comment":
    case "ProcessingInstruction": {
      const raw = src.slice(from, to);
      return { html: plainToHtmlLines(raw), text: raw };
    }

    default: {
      if (node.firstChild) {
        return renderInlineRange(src, node, from, to, insideLink, pageLinks);
      }
      const raw = src.slice(from, to);
      return { html: plainToHtmlLines(raw), text: raw };
    }
  }
}

function renderInlineSnippet(snippet: string): FormattedCopy {
  if (snippet.trim() === "") {
    return { html: "", text: "" };
  }
  const tree = parser.parse(snippet);
  const pageLinks = findPageLinks(snippet);
  const top = tree.topNode;
  const first = top.firstChild;
  if (first && first.name === "Paragraph" && !first.nextSibling) {
    return renderInlineRange(snippet, first, first.from, first.to, false, pageLinks);
  }
  return renderInlineRange(snippet, top, 0, snippet.length, false, pageLinks);
}

function stripLeadingQuoteMarks(
  src: string,
  node: SyntaxNode,
  from: number,
  to: number,
): string {
  const quoteMarks = collectChildren(node).filter(
    (c) => c.name === "QuoteMark" && c.from >= from && c.to <= to,
  );
  if (quoteMarks.length === 0) {
    return src.slice(from, to);
  }
  let out = "";
  let pos = from;
  for (const qm of quoteMarks) {
    if (qm.from > pos) {
      out += src.slice(pos, qm.from);
    }
    pos = qm.to;
    if (pos < to && src[pos] === " ") {
      pos += 1;
    }
  }
  if (pos < to) {
    out += src.slice(pos, to);
  }
  return out;
}

function renderFencedCode(src: string, node: SyntaxNode): FormattedCopy {
  const codeTextNode = node.getChild("CodeText");
  let code = "";
  if (codeTextNode) {
    code = stripLeadingQuoteMarks(src, codeTextNode, codeTextNode.from, codeTextNode.to);
  } else {
    // Fallback if parser omitted CodeText
    const rawLines = src.slice(node.from, node.to).split("\n");
    const inner = rawLines.slice(1);
    if (
      inner.length > 0 &&
      /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(inner[inner.length - 1])
    ) {
      inner.pop();
    }
    code = inner.join("\n");
  }
  if (code.endsWith("\n")) {
    code = code.slice(0, -1);
  }
  return {
    html: `<pre><code>${escapeHtml(code)}</code></pre>`,
    text: code,
  };
}

function renderIndentedCode(src: string, node: SyntaxNode): FormattedCopy {
  const raw = src.slice(node.from, node.to);
  const lines = raw.split("\n").map((line) => {
    if (line.startsWith("\t")) return line.slice(1);
    const m = /^ {1,4}/.exec(line);
    return m ? line.slice(m[0].length) : line;
  });
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const code = lines.join("\n");
  return {
    html: `<pre><code>${escapeHtml(code)}</code></pre>`,
    text: code,
  };
}

function renderAtxHeading(
  src: string,
  node: SyntaxNode,
  level: number,
  pageLinks: readonly PageLink[],
): FormattedCopy {
  const marks = collectChildren(node).filter((c) => c.name === "HeaderMark");
  let innerFrom = marks.length > 0 ? marks[0].to : node.from;
  let innerTo = marks.length > 1 ? marks[marks.length - 1].from : node.to;

  while (
    innerFrom < innerTo &&
    (src[innerFrom] === " " || src[innerFrom] === "\t")
  ) {
    innerFrom++;
  }
  while (
    innerTo > innerFrom &&
    (src[innerTo - 1] === " " || src[innerTo - 1] === "\t")
  ) {
    innerTo--;
  }

  const inner = renderInlineRange(src, node, innerFrom, innerTo, false, pageLinks);
  return {
    html: `<h${level}>${inner.html}</h${level}>`,
    text: inner.text,
  };
}

function renderSetextHeading(
  src: string,
  node: SyntaxNode,
  level: number,
  pageLinks: readonly PageLink[],
): FormattedCopy {
  const mark = node.getChild("HeaderMark");
  let innerTo = mark ? mark.from : node.to;
  while (innerTo > node.from && src[innerTo - 1] === "\n") {
    innerTo--;
  }
  const inner = renderInlineRange(src, node, node.from, innerTo, false, pageLinks);
  return {
    html: `<h${level}>${inner.html}</h${level}>`,
    text: inner.text,
  };
}

function renderList(
  src: string,
  node: SyntaxNode,
  ordered: boolean,
  depth: number,
  pageLinks: readonly PageLink[],
): FormattedCopy {
  const items = collectChildren(node).filter((c) => c.name === "ListItem");
  let startNum = 1;
  if (ordered && items.length > 0) {
    const firstMark = items[0].getChild("ListMark");
    if (firstMark) {
      const parsed = parseInt(src.slice(firstMark.from, firstMark.to), 10);
      if (!Number.isNaN(parsed)) {
        startNum = parsed;
      }
    }
  }

  const htmlItems: string[] = [];
  const textLines: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const children = collectChildren(item).filter((c) => c.name !== "ListMark");

    let checkbox: "unchecked" | "checked" | null = null;
    const inlinePartsHtml: string[] = [];
    const inlinePartsText: string[] = [];
    const nestedHtml: string[] = [];
    const nestedTextLines: string[] = [];

    for (let ci = 0; ci < children.length; ci++) {
      const child = children[ci];
      if (child.name === "BulletList") {
        const sub = renderList(src, child, false, depth + 1, pageLinks);
        nestedHtml.push(sub.html);
        if (sub.text) nestedTextLines.push(sub.text);
      } else if (child.name === "OrderedList") {
        const sub = renderList(src, child, true, depth + 1, pageLinks);
        nestedHtml.push(sub.html);
        if (sub.text) nestedTextLines.push(sub.text);
      } else if (child.name === "Paragraph") {
        let pFrom = child.from;
        const taskNode = child.getChild("Task");
        if (ci === 0 && taskNode) {
          const tm = taskNode.getChild("TaskMarker");
          if (tm) {
            const mark = src.slice(tm.from, tm.to);
            checkbox =
              mark === "[x]" || mark === "[X]" ? "checked" : "unchecked";
          }
          const rendered = renderInlineRange(src, child, child.from, child.to, false, pageLinks);
          if (rendered.html) inlinePartsHtml.push(rendered.html);
          if (rendered.text) inlinePartsText.push(rendered.text);
        } else {
          // Handle empty/bare checkbox like "- [X]" where GFM Task may not match
          if (ci === 0 && checkbox === null) {
            const rawSlice = src.slice(pFrom, child.to);
            const cb = /^(\[[ xX]\])(?:[ \t]+|$)/.exec(rawSlice);
            if (cb) {
              checkbox =
                cb[1] === "[x]" || cb[1] === "[X]" ? "checked" : "unchecked";
              pFrom += cb[0].length;
            }
          }
          const rendered = renderInlineRange(src, child, pFrom, child.to, false, pageLinks);
          if (rendered.html) inlinePartsHtml.push(rendered.html);
          if (rendered.text) inlinePartsText.push(rendered.text);
        }
      } else if (child.name === "Task") {
        const tm = child.getChild("TaskMarker");
        if (ci === 0 && tm) {
          const mark = src.slice(tm.from, tm.to);
          checkbox = mark === "[x]" || mark === "[X]" ? "checked" : "unchecked";
        }
        const rendered = renderInlineNode(src, child, child.from, child.to, false, pageLinks);
        if (rendered.html) inlinePartsHtml.push(rendered.html);
        if (rendered.text) inlinePartsText.push(rendered.text);
      } else {
        const block = renderBlockNode(src, child, pageLinks);
        if (block) {
          nestedHtml.push(block.html);
          if (block.text) nestedTextLines.push(block.text);
        }
      }
    }

    // Also detect empty "- [x]" where no Paragraph child was emitted at all
    if (checkbox === null && inlinePartsHtml.length === 0) {
      const markNode = item.getChild("ListMark");
      const afterMark = markNode ? src.slice(markNode.to, item.to).trim() : "";
      if (/^\[[ xX]\]$/.test(afterMark)) {
        checkbox =
          afterMark === "[x]" || afterMark === "[X]" ? "checked" : "unchecked";
      }
    }

    const ownHtml = inlinePartsHtml.join("<br>");
    const ownText = inlinePartsText.join("\n");
    const indent = "  ".repeat(depth);

    const formatListItemPlain = (prefix: string, body: string): string => {
      if (!body) return prefix;
      const lines = body.split("\n");
      if (lines.length === 1) return `${prefix} ${lines[0]}`;
      const contIndent = " ".repeat(prefix.length + 1);
      return [
        `${prefix} ${lines[0]}`,
        ...lines.slice(1).map((line) => {
          const stripped = line.replace(/^[ \t]+/, "");
          return stripped.length > 0 ? `${contIndent}${stripped}` : "";
        }),
      ].join("\n");
    };

    let liBodyHtml: string;
    let firstPlainLine: string;

    if (checkbox !== null) {
      const isChecked = checkbox === "checked";
      const box = isChecked ? "\u2611" : "\u2610";
      if (ownHtml) {
        liBodyHtml = isChecked ? `${box} <s>${ownHtml}</s>` : `${box} ${ownHtml}`;
      } else {
        liBodyHtml = box;
      }
      const prefix = `${indent}- [${isChecked ? "x" : " "}]`;
      firstPlainLine = formatListItemPlain(prefix, ownText);
    } else {
      liBodyHtml = ownHtml;
      const prefix = ordered ? `${indent}${startNum + i}.` : `${indent}-`;
      firstPlainLine = formatListItemPlain(prefix, ownText);
    }

    htmlItems.push(`<li>${liBodyHtml}${nestedHtml.join("")}</li>`);
    textLines.push(firstPlainLine);
    for (const nested of nestedTextLines) {
      textLines.push(nested);
    }
  }

  const openTag = ordered
    ? startNum === 1
      ? "<ol>"
      : `<ol start="${startNum}">`
    : "<ul>";
  const closeTag = ordered ? "</ol>" : "</ul>";

  return {
    html: `${openTag}${htmlItems.join("")}${closeTag}`,
    text: textLines.join("\n"),
  };
}

function renderBlockNode(
  src: string,
  node: SyntaxNode,
  pageLinks: readonly PageLink[],
): FormattedCopy | null {
  switch (node.name) {
    case "ATXHeading1":
      return renderAtxHeading(src, node, 1, pageLinks);
    case "ATXHeading2":
      return renderAtxHeading(src, node, 2, pageLinks);
    case "ATXHeading3":
      return renderAtxHeading(src, node, 3, pageLinks);
    case "ATXHeading4":
      return renderAtxHeading(src, node, 4, pageLinks);
    case "ATXHeading5":
      return renderAtxHeading(src, node, 5, pageLinks);
    case "ATXHeading6":
      return renderAtxHeading(src, node, 6, pageLinks);
    case "SetextHeading1":
      return renderSetextHeading(src, node, 1, pageLinks);
    case "SetextHeading2":
      return renderSetextHeading(src, node, 2, pageLinks);

    case "Paragraph": {
      const inner = renderInlineRange(src, node, node.from, node.to, false, pageLinks);
      if (inner.html === "" && inner.text === "") return null;
      return { html: `<p>${inner.html}</p>`, text: inner.text };
    }

    case "HorizontalRule":
      return { html: "<hr>", text: "---" };

    case "Blockquote": {
      const innerBlocks: FormattedCopy[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "QuoteMark") continue;
        const rendered = renderBlockNode(src, child, pageLinks);
        if (rendered) innerBlocks.push(rendered);
      }
      const html = `<blockquote>${innerBlocks.map((b) => b.html).join("\n")}</blockquote>`;
      const rawText = innerBlocks.map((b) => b.text).join("\n\n");
      const text = rawText
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n");
      return { html, text };
    }

    case "FencedCode":
      return renderFencedCode(src, node);

    case "CodeBlock":
      return renderIndentedCode(src, node);

    case "BulletList":
      return renderList(src, node, false, 0, pageLinks);

    case "OrderedList":
      return renderList(src, node, true, 0, pageLinks);

    case "HTMLBlock": {
      const raw = src.slice(node.from, node.to).replace(/\n+$/, "");
      if (raw.trim() === "") return null;
      return { html: `<p>${plainToHtmlLines(raw)}</p>`, text: raw };
    }

    case "LinkReference":
      return null;

    default: {
      const raw = src.slice(node.from, node.to).trim();
      if (!raw) return null;
      return { html: `<p>${plainToHtmlLines(raw)}</p>`, text: raw };
    }
  }
}

function renderMarkdownBlocks(chunk: string): FormattedCopy[] {
  if (chunk.trim() === "") {
    return [];
  }
  const tree = parser.parse(chunk);
  const pageLinks = findPageLinks(chunk);
  const blocks: FormattedCopy[] = [];
  for (let child = tree.topNode.firstChild; child; child = child.nextSibling) {
    const rendered = renderBlockNode(chunk, child, pageLinks);
    if (rendered) {
      blocks.push(rendered);
    }
  }
  return blocks;
}

function renderDocumentBlocks(doc: string): FormattedCopy[] {
  if (doc.trim() === "") {
    return [];
  }

  const topToggles = findToggles(doc).filter((t) => t.depth === 0);
  if (topToggles.length === 0) {
    return renderMarkdownBlocks(doc);
  }

  const lines = doc.split("\n");
  const blocks: FormattedCopy[] = [];
  let cursorLine = 1; // 1-based line number

  for (const toggle of topToggles) {
    if (toggle.detailsLine > cursorLine) {
      const before = lines.slice(cursorLine - 1, toggle.detailsLine - 1).join("\n");
      blocks.push(...renderMarkdownBlocks(before));
    }

    if (toggle.title.trim() !== "") {
      const titleInline = renderInlineSnippet(toggle.title);
      blocks.push({
        html: `<p><strong>${titleInline.html}</strong></p>`,
        text: titleInline.text,
      });
    }

    const innerLines = lines.slice(toggle.summaryLine, toggle.closeLine - 1);
    if (innerLines.length > 0) {
      blocks.push(...renderDocumentBlocks(innerLines.join("\n")));
    }

    cursorLine = toggle.closeLine + 1;
  }

  if (cursorLine <= lines.length) {
    const after = lines.slice(cursorLine - 1).join("\n");
    blocks.push(...renderMarkdownBlocks(after));
  }

  return blocks;
}

/** Converts a note's markdown into safe HTML and readable plain text for the clipboard. */
export function markdownToFormatted(markdown: string): FormattedCopy {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  if (normalized.trim() === "") {
    return { html: "", text: "" };
  }
  const blocks = renderDocumentBlocks(normalized);
  if (blocks.length === 0) {
    return { html: "", text: "" };
  }
  return {
    html: blocks.map((b) => b.html).join("\n"),
    text: blocks.map((b) => b.text).join("\n\n"),
  };
}
