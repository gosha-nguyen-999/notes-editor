import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  MAX_URL_SHOWN,
  applyLink,
  findLinks,
  hrefOf,
  isWebUrl,
  linkAt,
  looksLikeUrl,
  makeLink,
  pasteUrl,
  shortenUrl,
} from "../src/editor/links";
import { markdownExtension } from "../src/editor/md-style";

const links = (doc: string) => findLinks(EditorState.create({ doc, extensions: [markdownExtension()] }));

describe("findLinks", () => {
  it("finds [text](url) links with the range of their text", () => {
    const doc = "See [the docs](https://ex.com/a) now";
    expect(links(doc)).toEqual([
      {
        kind: "link",
        from: 4,
        to: 32,
        text: "the docs",
        textFrom: 5,
        textTo: 13,
        url: "https://ex.com/a",
        href: "https://ex.com/a",
      },
    ]);
  });

  it("finds <autolinks> and bare URLs, and opens www. addresses over https", () => {
    const doc = "a <https://auto.com> b https://bare.example.com/x?y=1 c www.foo.com";
    expect(links(doc).map((l) => [l.kind, l.text, l.href])).toEqual([
      ["autolink", "https://auto.com", "https://auto.com"],
      ["bare", "https://bare.example.com/x?y=1", "https://bare.example.com/x?y=1"],
      ["bare", "www.foo.com", "https://www.foo.com"],
    ]);
  });

  it("finds links with other schemes when written as [text](url)", () => {
    expect(links("[chat](slack://channel?id=1)")[0]).toMatchObject({ kind: "link", url: "slack://channel?id=1" });
  });

  it("skips reference links, inline code and code blocks", () => {
    expect(links("[ref][1] and `https://code.com`\n```\nhttps://in.code\n```")).toEqual([]);
  });
});

describe("linkAt", () => {
  it("finds the link around a position, edges included", () => {
    const l = links("x [a](https://a.com) y");
    expect(linkAt(l, 2)?.text).toBe("a");
    expect(linkAt(l, 20)?.text).toBe("a");
    expect(linkAt(l, 21)).toBe(null);
    expect(linkAt(l, 0)).toBe(null);
  });
});

describe("shortenUrl", () => {
  it(`keeps URLs up to ${MAX_URL_SHOWN} characters`, () => {
    expect(MAX_URL_SHOWN).toBe(50);
    expect(shortenUrl("https://example.com/short")).toBe("https://example.com/short");
  });

  it("shows the domain and the first path part of longer ones", () => {
    expect(shortenUrl("https://www.example.com/some/very/long/path?query=1&more=2&evenmore=3")).toBe(
      "example.com/some…",
    );
    expect(shortenUrl("http://docs.example.org/?q=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe("docs.example.org…");
  });
});

describe("hrefOf, isWebUrl and looksLikeUrl", () => {
  it("tells web links from links for other apps", () => {
    expect(hrefOf("www.a.com")).toBe("https://www.a.com");
    expect(hrefOf("slack://x")).toBe("slack://x");
    expect(isWebUrl("https://a.com")).toBe(true);
    expect(isWebUrl("HTTP://a.com")).toBe(true);
    expect(isWebUrl("slack://x")).toBe(false);
    expect(isWebUrl("mailto:a@b.com")).toBe(false);
  });

  it("recognises a pasted URL", () => {
    expect(looksLikeUrl("https://a.com/x")).toBe(true);
    expect(looksLikeUrl("  https://a.com/x \n")).toBe(true);
    expect(looksLikeUrl("slack://channel?id=1")).toBe(true);
    expect(looksLikeUrl("mailto:a@b.com")).toBe(true);
    expect(looksLikeUrl("www.a.com")).toBe(true);
    expect(looksLikeUrl("see https://a.com")).toBe(false);
    expect(looksLikeUrl("hello")).toBe(false);
    expect(looksLikeUrl("C:\\folder")).toBe(false);
  });
});

describe("makeLink and applyLink", () => {
  it("escapes brackets in the text and spaces and parentheses in the URL", () => {
    expect(makeLink("a [b]", "https://x.com/a b(c)")).toBe("[a \\[b\\]](https://x.com/a%20b%28c%29)");
  });

  it("uses the URL as the text when the text is empty", () => {
    expect(makeLink("  ", "https://x.com")).toBe("[https://x.com](https://x.com)");
  });

  it("replaces the selection, or the existing link, and puts the cursor after it", () => {
    const doc = "go here now";
    expect(applyLink({ doc, from: 3, to: 7 }, null, "here", "https://h.com")).toEqual({
      doc: "go [here](https://h.com) now",
      from: 24,
      to: 24,
    });
    const doc2 = "x [old](https://o.com) y";
    const existing = links(doc2)[0];
    expect(applyLink({ doc: doc2, from: 4, to: 4 }, existing, "new", "https://n.com").doc).toBe("x [new](https://n.com) y");
  });
});

describe("pasteUrl", () => {
  it("makes a link when a URL is pasted over selected text", () => {
    expect(pasteUrl({ doc: "read this please", from: 5, to: 9 }, "https://t.com")?.doc).toBe(
      "read [this](https://t.com) please",
    );
  });

  it("is null without a selection, for non-URLs, over several lines, or over a URL", () => {
    expect(pasteUrl({ doc: "abc", from: 1, to: 1 }, "https://t.com")).toBe(null);
    expect(pasteUrl({ doc: "abc", from: 0, to: 3 }, "not a url")).toBe(null);
    expect(pasteUrl({ doc: "a\nb", from: 0, to: 3 }, "https://t.com")).toBe(null);
    expect(pasteUrl({ doc: "https://old.com", from: 0, to: 15 }, "https://t.com")).toBe(null);
  });
});
