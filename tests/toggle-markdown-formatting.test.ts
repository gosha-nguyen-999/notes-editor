import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  hiddenMarkerRanges,
  markdownExtension,
  markdownStyles,
} from "../src/editor/md-style";
import { findLinks } from "../src/editor/links";
import { findCheckboxes } from "../src/editor/checkboxes";

const createState = (doc: string) =>
  EditorState.create({
    doc,
    extensions: [markdownExtension()],
  });

const stripHidden = (doc: string): string => {
  const ranges = hiddenMarkerRanges(createState(doc));
  let out = "";
  let pos = 0;
  for (const r of ranges) {
    out += doc.slice(pos, r.from);
    pos = r.to;
  }
  out += doc.slice(pos);
  return out;
};

describe("Markdown formatting inside <details> toggles without blank lines", () => {
  const toggleDoc = [
    "<details>",
    "<summary>Interview prep</summary>",
    "- **Problem**",
    "\t- IDF + stemming limitations",
    "- **Options explored**",
    "3. **Product you're proud of**-",
    "\t1. https://example.com/demo",
    "- [ ] Follow up with [Docs](https://docs.example.com)",
    "</details>",
  ].join("\n");

  it("styles bold text and hides ** markers inside a toggle with no blank line after <summary>", () => {
    const state = createState(toggleDoc);
    const styles = markdownStyles(state);
    const strongTexts = styles.marks
      .filter((m) => m.cls === "md-strong")
      .map((m) => toggleDoc.slice(m.from, m.to));

    expect(strongTexts).toEqual([
      "**Problem**",
      "**Options explored**",
      "**Product you're proud of**",
    ]);

    const visible = stripHidden(toggleDoc);
    expect(visible).toContain("- Problem\n");
    expect(visible).toContain("- Options explored\n");
    expect(visible).toContain("3. Product you're proud of-\n");
    expect(visible).not.toContain("**");
  });

  it("parses bare URLs, markdown links, and checkboxes inside a toggle with no blank line after <summary>", () => {
    const state = createState(toggleDoc);

    const links = findLinks(state);
    expect(links.map((l) => l.href)).toEqual([
      "https://example.com/demo",
      "https://docs.example.com",
    ]);

    const boxes = findCheckboxes(state);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].checked).toBe(false);
  });
});
