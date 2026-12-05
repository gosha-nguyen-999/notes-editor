import { describe, expect, it } from "vitest";
import { htmlToMarkdown, type HtmlNode } from "../src/editor/paste-html";

const t = (text: string): HtmlNode => ({ type: "text", text });
const el = (tag: string, attrs: Record<string, string> = {}, ...children: HtmlNode[]): HtmlNode => ({
  type: "element",
  tag,
  attrs,
  children,
});
const md = (...nodes: HtmlNode[]) => htmlToMarkdown(nodes);

describe("htmlToMarkdown: text and inline styles", () => {
  it("keeps plain text and collapses whitespace", () => {
    expect(md(t("  hello \n  world  "))).toBe("hello world");
  });

  it("converts bold, italic and strikethrough tags", () => {
    expect(md(el("p", {}, t("a "), el("strong", {}, t("b")), t(" "), el("em", {}, t("i")), t(" "), el("del", {}, t("s"))))).toBe(
      "a **b** *i* ~~s~~",
    );
    expect(md(el("b", {}, el("i", {}, t("both"))))).toBe("***both***");
  });

  it("reads styles the way Google Docs writes them", () => {
    const docs = el(
      "b",
      { style: "font-weight:normal;", id: "docs-internal-guid-1" },
      el("span", { style: "font-weight:700" }, t("Bold")),
      t(" and "),
      el("span", { style: "font-style:italic" }, t("it")),
      t(" and "),
      el("span", { style: "text-decoration:line-through" }, t("gone")),
    );
    expect(md(docs)).toBe("**Bold** and *it* and ~~gone~~");
  });

  it("keeps spaces at the edges outside the marks", () => {
    expect(md(t("a"), el("b", {}, t(" bold ")), t("c"))).toBe("a **bold** c");
  });

  it("escapes characters that would become markdown", () => {
    expect(md(t("2 * 3 = [six] `x` \\"))).toBe("2 \\* 3 = \\[six\\] \\`x\\` \\\\");
  });

  it("converts links and inline code", () => {
    expect(md(el("a", { href: "https://ex.com/a b" }, t("the docs")), t(" and "), el("code", {}, t("x = 1")))).toBe(
      "[the docs](https://ex.com/a%20b) and `x = 1`",
    );
  });

  it("keeps only the text of links that aren't web or mail links", () => {
    expect(md(el("a", { href: "javascript:alert(1)" }, t("click")))).toBe("click");
  });

  it("turns <br> into a new line", () => {
    expect(md(el("p", {}, t("one"), el("br"), t("two")))).toBe("one\ntwo");
  });

  it("drops scripts, styles and images", () => {
    expect(md(el("style", {}, t("p{}")), el("p", {}, t("ok"), el("img", { src: "x.png", alt: "pic" })), el("script", {}, t("bad()")))).toBe(
      "ok",
    );
  });
});

describe("htmlToMarkdown: blocks", () => {
  it("separates paragraphs with a blank line", () => {
    expect(md(el("p", {}, t("one")), el("p", {}, t("two")), el("div", {}, t("three")))).toBe("one\n\ntwo\n\nthree");
  });

  it("converts headings", () => {
    expect(md(el("h1", {}, t("Title")), el("h3", {}, t("Sub")), el("p", {}, t("x")))).toBe("# Title\n\n### Sub\n\nx");
  });

  it("converts nested bullet and numbered lists", () => {
    const list = el(
      "ul",
      {},
      el("li", {}, t("a"), el("ol", {}, el("li", {}, t("one")), el("li", {}, t("two")))),
      el("li", {}, el("p", {}, t("b"))),
    );
    expect(md(list)).toBe("- a\n  1. one\n  2. two\n- b");
  });

  it("converts checkbox list items", () => {
    const list = el(
      "ul",
      {},
      el("li", {}, el("input", { type: "checkbox", checked: "" }), t(" done")),
      el("li", {}, el("input", { type: "checkbox" }), t(" todo")),
    );
    expect(md(list)).toBe("- [x] done\n- [ ] todo");
  });

  it("converts quotes, dividers and code blocks", () => {
    expect(md(el("blockquote", {}, el("p", {}, t("q1")), el("p", {}, t("q2"))))).toBe("> q1\n> \n> q2");
    expect(md(el("p", {}, t("a")), el("hr"), el("p", {}, t("b")))).toBe("a\n\n---\n\nb");
    expect(md(el("pre", {}, el("code", {}, t("let x = 1;\n  y *= 2;\n"))))).toBe("```\nlet x = 1;\n  y *= 2;\n```");
  });

  it("keeps table rows as lines with cells separated by |", () => {
    const table = el(
      "table",
      {},
      el("tbody", {}, el("tr", {}, el("td", {}, t("a")), el("td", {}, t("b"))), el("tr", {}, el("td", {}, t("c")), el("td", {}, t("d")))),
    );
    expect(md(table)).toBe("a | b\nc | d");
  });

  it("handles blocks inside wrapper elements and never leaves more than one blank line", () => {
    const wrapped = el("span", {}, el("div", {}, el("p", {}, t("one"))), el("div", {}, el("br")), el("div", {}, el("p", {}, t("two"))));
    expect(md(wrapped)).toBe("one\n\ntwo");
  });

  it("gives an empty string for nothing useful", () => {
    expect(md()).toBe("");
    expect(md(el("p", {}, t("   ")), el("script", {}, t("x")))).toBe("");
  });
});
