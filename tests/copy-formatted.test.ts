import { describe, expect, it } from "vitest";
import { markdownToFormatted } from "../src/editor/copy-formatted";

describe("markdownToFormatted: empty and paragraphs", () => {
  it("returns empty strings for empty or whitespace-only input", () => {
    expect(markdownToFormatted("")).toEqual({ html: "", text: "" });
    expect(markdownToFormatted("   \n\t\r\n  ")).toEqual({ html: "", text: "" });
  });

  it("converts paragraphs and preserves soft line breaks as <br>", () => {
    expect(markdownToFormatted("First line\nSecond line\n\nNext paragraph")).toEqual({
      html: "<p>First line<br>Second line</p>\n<p>Next paragraph</p>",
      text: "First line\nSecond line\n\nNext paragraph",
    });
  });

  it("normalises CRLF line endings and keeps Vietnamese and emoji", () => {
    expect(markdownToFormatted("Xin ch\u00e0o \u{1F680}\r\n\r\nTi\u1ebfng Vi\u1ec7t")).toEqual({
      html: "<p>Xin ch\u00e0o \u{1F680}</p>\n<p>Ti\u1ebfng Vi\u1ec7t</p>",
      text: "Xin ch\u00e0o \u{1F680}\n\nTi\u1ebfng Vi\u1ec7t",
    });
  });
});

describe("markdownToFormatted: headings, quotes, dividers and code blocks", () => {
  it("converts ATX headings h1 through h6 and renders inline marks inside", () => {
    const md = "# Main **Title**\n\n### Sub *heading*\n\n###### Six ##\n\n#nospace";
    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<h1>Main <strong>Title</strong></h1>",
        "<h3>Sub <em>heading</em></h3>",
        "<h6>Six</h6>",
        "<p>#nospace</p>",
      ].join("\n"),
      text: "Main Title\n\nSub heading\n\nSix\n\n#nospace",
    });
  });

  it("converts blockquotes, dividers and fenced code blocks", () => {
    const md = [
      "> Quote **one**",
      "> line two",
      "",
      "---",
      "",
      "```ts",
      "const ok = a < b && c > d;",
      "  return ok;",
      "```",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<blockquote><p>Quote <strong>one</strong><br>line two</p></blockquote>",
        "<hr>",
        "<pre><code>const ok = a &lt; b &amp;&amp; c &gt; d;\n  return ok;</code></pre>",
      ].join("\n"),
      text: [
        "> Quote one\n> line two",
        "---",
        "const ok = a < b && c > d;\n  return ok;",
      ].join("\n\n"),
    });
  });

  it("handles multi-paragraph blockquotes with '>' on the blank separator line", () => {
    expect(markdownToFormatted("> First\n>\n> Second")).toEqual({
      html: "<blockquote><p>First</p>\n<p>Second</p></blockquote>",
      text: "> First\n>\n> Second",
    });
  });
});

describe("markdownToFormatted: inline styles, code and escapes", () => {
  it("converts bold, italic, strikethrough and nested combinations", () => {
    expect(markdownToFormatted("A **bold** and *italic* and ~~gone~~ and ***both***.")).toEqual({
      html: "<p>A <strong>bold</strong> and <em>italic</em> and <s>gone</s> and <em><strong>both</strong></em>.</p>",
      text: "A bold and italic and gone and both.",
    });
  });

  it("converts inline code, escaping HTML characters and stripping padded backtick fences", () => {
    expect(markdownToFormatted("Run `a < b && c` or `` `tick` ``.")).toEqual({
      html: "<p>Run <code>a &lt; b &amp;&amp; c</code> or <code>`tick`</code>.</p>",
      text: "Run a < b && c or `tick`.",
    });
  });

  it("unescapes backslash-escaped markdown punctuation and HTML-escapes the result", () => {
    expect(markdownToFormatted("\\*not italic\\* and \\[brackets\\] and \\\\ and \\<tag\\>")).toEqual({
      html: "<p>*not italic* and [brackets] and \\ and &lt;tag&gt;</p>",
      text: "*not italic* and [brackets] and \\ and <tag>",
    });
  });
});

describe("markdownToFormatted: links and URL safety", () => {
  it("renders markdown links with styled labels and HTML-escaped hrefs", () => {
    const md = "See [**the** guide](https://example.com/a?x=1&y=2) and [Email](mailto:hi@example.com).";
    expect(markdownToFormatted(md)).toEqual({
      html: '<p>See <a href="https://example.com/a?x=1&amp;y=2"><strong>the</strong> guide</a> and <a href="mailto:hi@example.com">Email</a>.</p>',
      text: "See the guide (https://example.com/a?x=1&y=2) and Email (mailto:hi@example.com).",
    });
  });

  it("renders autolinks and bare URLs without duplicating the URL in plain text", () => {
    const md = "Visit https://example.com/docs or <https://example.org> or www.example.net or [https://same.example](https://same.example)";
    expect(markdownToFormatted(md)).toEqual({
      html: '<p>Visit <a href="https://example.com/docs">https://example.com/docs</a> or <a href="https://example.org">https://example.org</a> or <a href="https://www.example.net">www.example.net</a> or <a href="https://same.example">https://same.example</a></p>',
      text: "Visit https://example.com/docs or https://example.org or www.example.net or https://same.example",
    });
  });

  it("allows safe app schemes like slack://", () => {
    expect(markdownToFormatted("[Open thread](slack://channel?team=T1&id=C1)")).toEqual({
      html: '<p><a href="slack://channel?team=T1&amp;id=C1">Open thread</a></p>',
      text: "Open thread (slack://channel?team=T1&id=C1)",
    });
  });

  it("strips blocked or scheme-less links down to their label text", () => {
    const md = [
      "[Bad js](javascript:alert(1))",
      "[Bad data](data:text/html,<script>alert(1)</script>)",
      "[Bad file](file:///C:/secret.txt)",
      "[Relative](/etc/passwd)",
    ].join(" / ");
    expect(markdownToFormatted(md)).toEqual({
      html: "<p>Bad js / Bad data / Bad file / Relative</p>",
      text: "Bad js / Bad data / Bad file / Relative",
    });
  });
});

describe("markdownToFormatted: lists and checkboxes", () => {
  it("converts nested bullet and numbered lists, and custom start numbers", () => {
    const md = [
      "- First **item**",
      "  1. Sub one",
      "  2. Sub two",
      "- Second",
      "",
      "3. Third",
      "4. Fourth",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<ul><li>First <strong>item</strong><ol><li>Sub one</li><li>Sub two</li></ol></li><li>Second</li></ul>",
        '<ol start="3"><li>Third</li><li>Fourth</li></ol>',
      ].join("\n"),
      text: "- First item\n  1. Sub one\n  2. Sub two\n- Second\n\n3. Third\n4. Fourth",
    });
  });

  it("converts checkboxes with ballot boxes and strikes only the checked item's own text", () => {
    const md = [
      "- [ ] Write **spec**",
      "- [x] Ship *v1*",
      "  - [ ] Follow-up item",
      "- [X]",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: "<ul><li>\u2610 Write <strong>spec</strong></li><li>\u2611 <s>Ship <em>v1</em></s><ul><li>\u2610 Follow-up item</li></ul></li><li>\u2611</li></ul>",
      text: "- [ ] Write spec\n- [x] Ship v1\n  - [ ] Follow-up item\n- [x]",
    });
  });

  it("handles 4-space indented sub-lists", () => {
    const md = "- Parent\n    - Child";
    expect(markdownToFormatted(md)).toEqual({
      html: "<ul><li>Parent<ul><li>Child</li></ul></li></ul>",
      text: "- Parent\n  - Child",
    });
  });
});

describe("markdownToFormatted: toggle blocks and HTML safety", () => {
  it("renders both closed and open toggles as a bold title followed by their inner blocks", () => {
    const md = [
      "Intro",
      "",
      "<details>",
      "<summary>Closed section</summary>",
      "",
      "- Hidden bullet",
      "",
      "</details>",
      "",
      "<details open>",
      "<summary>Open *section* &amp; &lt;tag&gt;</summary>",
      "",
      "Body text",
      "",
      "</details>",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<p>Intro</p>",
        "<p><strong>Closed section</strong></p>",
        "<ul><li>Hidden bullet</li></ul>",
        "<p><strong>Open <em>section</em> &amp; &lt;tag&gt;</strong></p>",
        "<p>Body text</p>",
      ].join("\n"),
      text: [
        "Intro",
        "Closed section",
        "- Hidden bullet",
        "Open section & <tag>",
        "Body text",
      ].join("\n\n"),
    });
  });

  it("renders nested toggles to 3 levels in document order", () => {
    const md = [
      "<details>",
      "<summary>Level 1</summary>",
      "",
      "<details>",
      "<summary>Level 2</summary>",
      "",
      "<details>",
      "<summary>Level 3</summary>",
      "",
      "Deep **note**",
      "",
      "</details>",
      "",
      "</details>",
      "",
      "</details>",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<p><strong>Level 1</strong></p>",
        "<p><strong>Level 2</strong></p>",
        "<p><strong>Level 3</strong></p>",
        "<p>Deep <strong>note</strong></p>",
      ].join("\n"),
      text: "Level 1\n\nLevel 2\n\nLevel 3\n\nDeep note",
    });
  });

  it("keeps <details> inside fenced code blocks as literal code", () => {
    const md = "```\n<details>\n<summary>Code</summary>\n</details>\n```";
    expect(markdownToFormatted(md)).toEqual({
      html: "<pre><code>&lt;details&gt;\n&lt;summary&gt;Code&lt;/summary&gt;\n&lt;/details&gt;</code></pre>",
      text: "<details>\n<summary>Code</summary>\n</details>",
    });
  });

  it("escapes all raw HTML in notes (blocks, inline tags and broken toggles)", () => {
    const md = [
      "<script>alert('xss')</script>",
      "",
      'Text with <img src="x" onerror="alert(1)"> and <b>raw</b>.',
      "",
      "<details>",
      "<summary>Unclosed</summary>",
      "",
      "stays safe",
    ].join("\n");

    const out = markdownToFormatted(md);
    expect(out.html).not.toContain("<script>");
    expect(out.html).not.toContain("<img");
    expect(out.html).not.toContain("<b>");
    expect(out.html).not.toContain("<details>");
    expect(out.html).not.toContain("<summary>");
    expect(out.html).toContain("&lt;script&gt;alert('xss')&lt;/script&gt;");
    expect(out.html).toContain('&lt;img src="x" onerror="alert(1)"&gt;');
    expect(out.html).toContain("&lt;b&gt;raw&lt;/b&gt;");
    expect(out.html).toContain("&lt;details&gt;");
  });
});
