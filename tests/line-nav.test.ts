import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { editableLineBounds } from "../src/editor/line-nav";
import { markdownExtension } from "../src/editor/md-style";
import { toggleField } from "../src/editor/toggles-extension";

function makeState(doc: string): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdownExtension(), toggleField],
  });
  ensureSyntaxTree(state, state.doc.length, 500);
  return state;
}

describe("editableLineBounds (src/editor/line-nav.ts)", () => {
  it("clamps ATX headings after the hidden # prefix with hardStart", () => {
    const state = makeState("## Weekly plan");
    const b = editableLineBounds(state, 5);
    expect(b.hardStart).toBe(true);
    expect(b.inCodeBlock).toBe(false);
    expect(b.lineFrom).toBe(3);
    expect(b.contentStart).toBe(3);
    expect(b.contentEnd).toBe("## Weekly plan".length);
  });

  it("clamps checkboxes (plain, indented, and numbered) after the checkbox marker with hardStart", () => {
    const doc = [
      "- [ ] Buy milk",
      "\t- [x] Nested task",
      "1. [ ] Numbered task",
    ].join("\n");
    const state = makeState(doc);

    const l1 = state.doc.line(1);
    const b1 = editableLineBounds(state, l1.to);
    expect(b1.hardStart).toBe(true);
    expect(doc.slice(b1.contentStart, b1.contentEnd)).toBe("Buy milk");

    const l2 = state.doc.line(2);
    const b2 = editableLineBounds(state, l2.to);
    expect(b2.hardStart).toBe(true);
    expect(doc.slice(b2.contentStart, b2.contentEnd)).toBe("Nested task");

    const l3 = state.doc.line(3);
    const b3 = editableLineBounds(state, l3.to);
    expect(b3.hardStart).toBe(true);
    expect(doc.slice(b3.contentStart, b3.contentEnd)).toBe("Numbered task");
  });

  it("uses soft smart-Home bounds for bullets, blockquotes, and indented plain lines", () => {
    const doc = ["- Bullet item", "> Quoted text", "    Indented line"].join(
      "\n",
    );
    const state = makeState(doc);

    const l1 = state.doc.line(1);
    const b1 = editableLineBounds(state, l1.to);
    expect(b1.hardStart).toBe(false);
    expect(b1.lineFrom).toBe(l1.from);
    expect(doc.slice(b1.contentStart, b1.contentEnd)).toBe("Bullet item");

    const l2 = state.doc.line(2);
    const b2 = editableLineBounds(state, l2.to);
    expect(b2.hardStart).toBe(false);
    expect(b2.lineFrom).toBe(l2.from);
    expect(doc.slice(b2.contentStart, b2.contentEnd)).toBe("Quoted text");

    const l3 = state.doc.line(3);
    const b3 = editableLineBounds(state, l3.to);
    expect(b3.hardStart).toBe(false);
    expect(b3.lineFrom).toBe(l3.from);
    expect(doc.slice(b3.contentStart, b3.contentEnd)).toBe("Indented line");
  });

  it("ignores Markdown prefixes inside fenced code blocks", () => {
    const doc = ["```md", "  # not a heading", "  - [ ] not a checkbox", "```"].join(
      "\n",
    );
    const state = makeState(doc);

    const l2 = state.doc.line(2);
    const b2 = editableLineBounds(state, l2.to);
    expect(b2.inCodeBlock).toBe(true);
    expect(b2.hardStart).toBe(false);
    expect(b2.lineFrom).toBe(l2.from);
    expect(doc.slice(b2.contentStart, b2.contentEnd)).toBe("# not a heading");

    const l3 = state.doc.line(3);
    const b3 = editableLineBounds(state, l3.to);
    expect(b3.inCodeBlock).toBe(true);
    expect(b3.hardStart).toBe(false);
    expect(doc.slice(b3.contentStart, b3.contentEnd)).toBe(
      "- [ ] not a checkbox",
    );
  });

  it("clamps toggle summary lines and closed toggle bodies strictly inside <summary>...</summary>", () => {
    const closedDoc = [
      "<details>",
      "<summary>Toggle Title</summary>",
      "",
      "Hidden body line",
      "",
      "</details>",
    ].join("\n");
    const closedState = makeState(closedDoc);

    const summaryLine = closedState.doc.line(2);
    const bSummary = editableLineBounds(closedState, summaryLine.from + 12);
    expect(bSummary.hardStart).toBe(true);
    expect(closedDoc.slice(bSummary.contentStart, bSummary.contentEnd)).toBe(
      "Toggle Title",
    );

    // Closed toggle body clamps back to the summary title bounds
    const hiddenBodyLine = closedState.doc.line(4);
    const bHidden = editableLineBounds(closedState, hiddenBodyLine.from + 3);
    expect(bHidden.hardStart).toBe(true);
    expect(closedDoc.slice(bHidden.contentStart, bHidden.contentEnd)).toBe(
      "Toggle Title",
    );

    // Open toggle body lines keep normal editable bounds
    const openDoc = closedDoc.replace("<details>", "<details open>");
    const openState = makeState(openDoc);
    const openBodyLine = openState.doc.line(4);
    const bOpenBody = editableLineBounds(openState, openBodyLine.from + 3);
    expect(bOpenBody.hardStart).toBe(false);
    expect(openDoc.slice(bOpenBody.contentStart, bOpenBody.contentEnd)).toBe(
      "Hidden body line",
    );
  });
});
