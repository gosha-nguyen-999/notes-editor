import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdownExtension, markdownStyles } from "../src/editor/md-style";

const styles = (doc: string) => markdownStyles(EditorState.create({ doc, extensions: [markdownExtension()] }));

describe("markdownStyles", () => {
  it("styles a heading line and dims its # marks", () => {
    expect(styles("# Title")).toEqual({
      lines: [{ line: 1, cls: "md-h1" }],
      marks: [{ from: 0, to: 1, cls: "md-symbol" }],
    });
  });

  it("uses h1, h2 and h3 sizes; h4 to h6 look like h3; # without a space is text", () => {
    expect(styles("#### Deep\n## Two\nnot#heading\n#nospace")).toEqual({
      lines: [
        { line: 1, cls: "md-h3" },
        { line: 2, cls: "md-h2" },
      ],
      marks: [
        { from: 0, to: 4, cls: "md-symbol" },
        { from: 10, to: 12, cls: "md-symbol" },
      ],
    });
  });

  it("styles bold, italic, strikethrough and inline code, and dims their marks", () => {
    const doc = "Some **bold** and *it* and ~~gone~~ and `code`.";
    expect(styles(doc).marks).toEqual([
      { from: 5, to: 13, cls: "md-strong" },
      { from: 5, to: 7, cls: "md-symbol" },
      { from: 11, to: 13, cls: "md-symbol" },
      { from: 18, to: 22, cls: "md-em" },
      { from: 18, to: 19, cls: "md-symbol" },
      { from: 21, to: 22, cls: "md-symbol" },
      { from: 27, to: 35, cls: "md-strike" },
      { from: 27, to: 29, cls: "md-symbol" },
      { from: 33, to: 35, cls: "md-symbol" },
      { from: 40, to: 46, cls: "md-code" },
      { from: 40, to: 41, cls: "md-symbol" },
      { from: 45, to: 46, cls: "md-symbol" },
    ]);
    expect(styles(doc).lines).toEqual([]);
  });

  it("styles quotes, dividers and fenced code by line", () => {
    const doc = "> quote **b**\n> two\n\n---\n\n```js\nx\n```";
    expect(styles(doc)).toEqual({
      lines: [
        { line: 1, cls: "md-quote" },
        { line: 2, cls: "md-quote" },
        { line: 4, cls: "md-hr" },
        { line: 6, cls: "md-codeblock" },
        { line: 7, cls: "md-codeblock" },
        { line: 8, cls: "md-codeblock" },
      ],
      marks: [
        { from: 0, to: 1, cls: "md-symbol" },
        { from: 8, to: 13, cls: "md-strong" },
        { from: 8, to: 10, cls: "md-symbol" },
        { from: 11, to: 13, cls: "md-symbol" },
        { from: 14, to: 15, cls: "md-symbol" },
        { from: 26, to: 29, cls: "md-symbol" },
        { from: 29, to: 31, cls: "md-symbol" },
        { from: 34, to: 37, cls: "md-symbol" },
      ],
    });
  });

  it("leaves list markers and checkboxes alone (later tasks style them)", () => {
    expect(styles("- [ ] task **b**\n1. one")).toEqual({
      lines: [],
      marks: [
        { from: 11, to: 16, cls: "md-strong" },
        { from: 11, to: 13, cls: "md-symbol" },
        { from: 14, to: 16, cls: "md-symbol" },
      ],
    });
  });

  it("keeps <details> and other HTML as plain text, with no styles", () => {
    expect(styles("<details>\n<summary>Hi</summary>\n\nbody\n\n</details>")).toEqual({ lines: [], marks: [] });
  });

  it("gives nothing for plain text", () => {
    expect(styles("just words\nmore words")).toEqual({ lines: [], marks: [] });
  });
});
