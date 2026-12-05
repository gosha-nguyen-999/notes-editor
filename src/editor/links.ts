import type { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { TextState } from "./lists";

export interface LinkInfo {
  kind: "link" | "autolink" | "bare";
  from: number;
  to: number;
  text: string;
  textFrom: number;
  textTo: number;
  url: string;
  href: string;
}

export const MAX_URL_SHOWN = 50;

export function hrefOf(url: string): string {
  const trimmed = url.trim();
  if (/^www\./i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function isWebUrl(href: string): boolean {
  return /^https?:\/\//i.test(href.trim());
}

const BLOCKED_SCHEMES = new Set([
  "file",
  "javascript",
  "data",
  "vbscript",
  "ms-msdt",
  "search-ms",
  "search",
  "ms-officecmd",
  "ms-cxh",
  "ms-appinstaller",
  "shell",
]);

export function isBlockedLink(href: string): boolean {
  const trimmed = href.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith("\\") ||
    trimmed.startsWith("/")
  ) {
    return true;
  }
  const colon = trimmed.indexOf(":");
  if (colon === -1) {
    return true;
  }
  const scheme = trimmed.slice(0, colon);
  if (scheme.length < 2 || !/^[a-z][a-z0-9+.-]+$/i.test(scheme)) {
    return true;
  }
  return BLOCKED_SCHEMES.has(scheme.toLowerCase());
}

export function looksLikeUrl(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) {
    return false;
  }
  if (/^www\.[^\s./]+(?:\.[^\s./]+)+(?:[/?#]\S*)?$/i.test(trimmed)) {
    return true;
  }
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(trimmed)) {
    return true;
  }
  if (/^[a-z][a-z0-9+.-]+:\/\/\S+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function shortenUrl(url: string): string {
  if (url.length <= MAX_URL_SHOWN) {
    return url;
  }
  const normalized = hrefOf(url);
  if (isWebUrl(normalized)) {
    try {
      const parsed = new URL(normalized);
      const host = parsed.host.replace(/^www\./i, "");
      const segments = parsed.pathname.split("/").filter(Boolean);
      const base = segments.length > 0 ? `${host}/${segments[0]}` : host;
      const truncated =
        base.length > MAX_URL_SHOWN - 1
          ? base.slice(0, MAX_URL_SHOWN - 1)
          : base;
      return `${truncated}…`;
    } catch {
      // Fall through to plain truncation
    }
  }
  return `${url.slice(0, MAX_URL_SHOWN - 1)}…`;
}

export function findLinks(state: EditorState): LinkInfo[] {
  const doc = state.doc;
  const tree = ensureSyntaxTree(state, doc.length, 5000) ?? syntaxTree(state);
  const results: LinkInfo[] = [];

  tree.iterate({
    enter(nodeRef) {
      const name = nodeRef.name;
      if (
        name === "InlineCode" ||
        name === "FencedCode" ||
        name === "CodeBlock" ||
        name === "Image" ||
        name === "LinkReference"
      ) {
        return false;
      }

      if (name === "Link") {
        const node = nodeRef.node;
        let openBracketEnd = -1;
        let closeBracketStart = -1;
        let urlNode: { from: number; to: number } | null = null;
        let hasLinkLabel = false;

        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (child.name === "LinkLabel") {
            hasLinkLabel = true;
          } else if (child.name === "URL") {
            urlNode = { from: child.from, to: child.to };
          } else if (child.name === "LinkMark") {
            const mark = doc.sliceString(child.from, child.to);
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
          let rawUrl = doc.sliceString(urlNode.from, urlNode.to);
          if (rawUrl.startsWith("<") && rawUrl.endsWith(">")) {
            rawUrl = rawUrl.slice(1, -1);
          }
          const text = doc.sliceString(openBracketEnd, closeBracketStart);
          results.push({
            kind: "link",
            from: node.from,
            to: node.to,
            text,
            textFrom: openBracketEnd,
            textTo: closeBracketStart,
            url: rawUrl,
            href: hrefOf(rawUrl),
          });
        }
        return false;
      }

      if (name === "Autolink") {
        const node = nodeRef.node;
        let urlNode: { from: number; to: number } | null = null;
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (child.name === "URL") {
            urlNode = { from: child.from, to: child.to };
            break;
          }
        }
        if (urlNode) {
          const url = doc.sliceString(urlNode.from, urlNode.to);
          results.push({
            kind: "autolink",
            from: node.from,
            to: node.to,
            text: url,
            textFrom: urlNode.from,
            textTo: urlNode.to,
            url,
            href: hrefOf(url),
          });
        }
        return false;
      }

      if (name === "URL") {
        const url = doc.sliceString(nodeRef.from, nodeRef.to);
        results.push({
          kind: "bare",
          from: nodeRef.from,
          to: nodeRef.to,
          text: url,
          textFrom: nodeRef.from,
          textTo: nodeRef.to,
          url,
          href: hrefOf(url),
        });
        return false;
      }
    },
  });

  return results;
}

export function linkAt(links: LinkInfo[], pos: number): LinkInfo | null {
  for (const link of links) {
    if (pos >= link.from && pos <= link.to) {
      return link;
    }
  }
  return null;
}

export function makeLink(text: string, url: string): string {
  const cleanUrl = url.trim();
  const label = text.trim() === "" ? cleanUrl : text;
  const escapedText = label.replace(/([\[\]])/g, "\\$1");
  const escapedUrl = cleanUrl
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
  return `[${escapedText}](${escapedUrl})`;
}

/** Replace `existing` (if given) or the selection with the link; cursor after it. */
export function applyLink(
  s: TextState,
  existing: LinkInfo | null,
  text: string,
  url: string,
): TextState {
  const from = existing ? existing.from : s.from;
  const to = existing ? existing.to : s.to;
  const md = makeLink(text, url);
  const doc = s.doc.slice(0, from) + md + s.doc.slice(to);
  const caret = from + md.length;
  return { doc, from: caret, to: caret };
}

/** URL pasted over selected text on one line (that isn't itself a URL) → a link; else null. */
export function pasteUrl(s: TextState, pasted: string): TextState | null {
  if (s.from === s.to) return null;
  if (!looksLikeUrl(pasted)) return null;
  const selected = s.doc.slice(s.from, s.to);
  if (selected.includes("\n") || selected.includes("\r")) return null;
  if (selected.trim().length === 0) return null;
  if (looksLikeUrl(selected)) return null;
  return applyLink(s, null, selected, pasted.trim());
}
