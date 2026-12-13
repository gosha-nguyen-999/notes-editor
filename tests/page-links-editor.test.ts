import { describe, expect, it } from "vitest";
import { findPageLinks } from "../src/core/page-links";
import type { TreeNode } from "../src/core/pages";
import { markdownToFormatted } from "../src/editor/copy-formatted";
import {
  applyPageLinkEdit,
  applyPageLinkPick,
  pageLinkAt,
  pageLinkTrigger,
  pagePickerResults,
  removePageLink,
  resolvePageTarget,
} from "../src/editor/page-links-editor";

const tree: TreeNode[] = [
  {
    name: "Archive",
    path: "Archive",
    hasFile: false,
    children: [{ name: "Old", path: "Archive/Old", hasFile: true, children: [] }],
  },
  { name: "home", path: "home", hasFile: true, children: [] },
  {
    name: "H\u00f2a",
    path: "H\u00f2a",
    hasFile: true,
    children: [{ name: "K\u1ebf ho\u1ea1ch", path: "H\u00f2a/K\u1ebf ho\u1ea1ch", hasFile: true, children: [] }],
  },
  {
    name: "Work",
    path: "Work",
    hasFile: true,
    children: [
      { name: "Week 2", path: "Work/Week 2", hasFile: true, children: [] },
      { name: "Week 10", path: "Work/Week 10", hasFile: true, children: [] },
    ],
  },
];

describe("pageLinkAt", () => {
  it("finds the link covering pos (edges included) and returns null outside", () => {
    const links = findPageLinks("See [[Work/Week 2]] ok");
    expect(pageLinkAt(links, 3)).toBeNull();
    expect(pageLinkAt(links, 4)?.target).toBe("Work/Week 2");
    expect(pageLinkAt(links, 10)?.target).toBe("Work/Week 2");
    expect(pageLinkAt(links, 19)?.target).toBe("Work/Week 2");
    expect(pageLinkAt(links, 20)).toBeNull();
  });
});

describe("resolvePageTarget", () => {
  it("matches existing pages case-insensitively and in NFC, returning the canonical path", () => {
    expect(resolvePageTarget(tree, "Work/Week 2")).toBe("Work/Week 2");
    expect(resolvePageTarget(tree, "work/week 2")).toBe("Work/Week 2");
    expect(resolvePageTarget(tree, "Ho\u0300a/ke\u0302\u0301 hoa\u0323ch")).toBe(
      "H\u00f2a/K\u1ebf ho\u1ea1ch",
    );
    expect(resolvePageTarget(tree, "Archive")).toBe("Archive");
  });

  it("returns null for missing or blank targets", () => {
    expect(resolvePageTarget(tree, "Work/Week 99")).toBeNull();
    expect(resolvePageTarget(tree, "Week 2")).toBeNull(); // nested page requires full path
    expect(resolvePageTarget(tree, "")).toBeNull();
  });
});

describe("pageLinkTrigger", () => {
  it("detects [[ and [[query right before the cursor", () => {
    expect(pageLinkTrigger("See [[", 6)).toEqual({ from: 4, to: 6, query: "" });
    expect(pageLinkTrigger("See [[we", 8)).toEqual({ from: 4, to: 8, query: "we" });
    expect(pageLinkTrigger("See [[Work/We]] rest", 13)).toEqual({
      from: 4,
      to: 13,
      query: "Work/We",
    });
  });

  it("returns null after closing ]], after |, across newlines, or with nested [", () => {
    expect(pageLinkTrigger("[[Work]]", 8)).toBeNull();
    expect(pageLinkTrigger("[[Work|la", 9)).toBeNull();
    expect(pageLinkTrigger("[[\nWork", 7)).toBeNull();
    expect(pageLinkTrigger("[[a[b", 5)).toBeNull();
    expect(pageLinkTrigger("plain text", 5)).toBeNull();
  });

  it("ignores escaped \\[[, embeds ![[, inline code spans, and fenced code blocks", () => {
    expect(pageLinkTrigger("\\[[we", 5)).toBeNull();
    expect(pageLinkTrigger("\\\\[[we", 6)).toEqual({ from: 2, to: 6, query: "we" });
    expect(pageLinkTrigger("![[we", 5)).toBeNull();
    expect(pageLinkTrigger("`[[we`", 5)).toBeNull();
    expect(pageLinkTrigger("`code` [[we", 11)).toEqual({ from: 7, to: 11, query: "we" });
    expect(pageLinkTrigger("```\n[[we\n```", 8)).toBeNull();
    expect(pageLinkTrigger("```\ncode\n```\n[[we", 17)).toEqual({
      from: 13,
      to: 17,
      query: "we",
    });
  });
});

describe("pagePickerResults", () => {
  it("with blank query lists recent pages first, then remaining pages in tree order, excluding current", () => {
    const items = pagePickerResults(tree, "", ["Work/Week 10", "Missing/Page", "home"], "Work");
    expect(items.map((i) => i.path)).toEqual([
      "Work/Week 10",
      "home",
      "Archive",
      "Archive/Old",
      "H\u00f2a",
      "H\u00f2a/K\u1ebf ho\u1ea1ch",
      "Work/Week 2",
    ]);
    expect(items[0]).toEqual({ path: "Work/Week 10", name: "Week 10", parentLabel: "Work" });
    expect(items[1]).toEqual({ path: "home", name: "home", parentLabel: "" });
  });

  it("matches accent-insensitively across name and parent path, ranking prefix matches first", () => {
    const hoa = pagePickerResults(tree, "ke hoach");
    expect(hoa.map((i) => i.path)).toEqual(["H\u00f2a/K\u1ebf ho\u1ea1ch"]);

    const week = pagePickerResults(tree, "week", ["Work/Week 10"]);
    expect(week.map((i) => i.path)).toEqual(["Work/Week 10", "Work/Week 2"]);

    const byParent = pagePickerResults(tree, "archive old");
    expect(byParent.map((i) => i.path)).toEqual(["Archive/Old"]);
  });

  it("respects limit", () => {
    expect(pagePickerResults(tree, "", [], null, 2)).toHaveLength(2);
    expect(pagePickerResults(tree, "", [], null, 0)).toEqual([]);
  });
});

describe("applyPageLinkPick, applyPageLinkEdit, removePageLink", () => {
  it("applyPageLinkPick replaces the trigger with [[path]] and consumes an immediate closing ]]", () => {
    const doc1 = "See [[we end";
    const trig1 = pageLinkTrigger(doc1, 8)!;
    expect(applyPageLinkPick({ doc: doc1, from: 8, to: 8 }, trig1, "Work/Week 2")).toEqual({
      doc: "See [[Work/Week 2]] end",
      from: 19,
      to: 19,
    });

    const doc2 = "See [[we]] end";
    const trig2 = pageLinkTrigger(doc2, 8)!;
    expect(applyPageLinkPick({ doc: doc2, from: 8, to: 8 }, trig2, "Work/Week 2")).toEqual({
      doc: "See [[Work/Week 2]] end",
      from: 19,
      to: 19,
    });
  });

  it("applyPageLinkEdit updates target and optional label, putting cursor after ]]", () => {
    const doc = "Read [[Work/Week 2]] now";
    const link = findPageLinks(doc)[0];
    expect(applyPageLinkEdit({ doc, from: 8, to: 8 }, link, "Work/Week 10", "Sprint")).toEqual({
      doc: "Read [[Work/Week 10|Sprint]] now",
      from: 28,
      to: 28,
    });
    expect(applyPageLinkEdit({ doc, from: 8, to: 8 }, link, "home", "")).toEqual({
      doc: "Read [[home]] now",
      from: 13,
      to: 13,
    });
  });

  it("removePageLink unwraps to displayText and places cursor at its end", () => {
    const doc1 = "See [[Work/Week 2]] ok";
    const link1 = findPageLinks(doc1)[0];
    expect(removePageLink({ doc: doc1, from: 6, to: 6 }, link1)).toEqual({
      doc: "See Week 2 ok",
      from: 10,
      to: 10,
    });

    const doc2 = "See [[Work/Week 2|Sprint]] ok";
    const link2 = findPageLinks(doc2)[0];
    expect(removePageLink({ doc: doc2, from: 6, to: 6 }, link2)).toEqual({
      doc: "See Sprint ok",
      from: 10,
      to: 10,
    });
  });
});

describe("markdownToFormatted with [[Page links]]", () => {
  it("renders [[Page links]] as their display text in HTML and plain text, escaping HTML chars", () => {
    const md = [
      "# Plan for [[Work/Week 2]]",
      "",
      "See **[[Work/Week 2]]** and [[Work/Week 2|Sprint & <Q2>]].",
      "",
      "- [x] Review [[Work/Week 10|Retro]]",
      "",
      "<details>",
      "<summary>Notes for [[home]]</summary>",
      "",
      "Linked [[Archive/Old]].",
      "",
      "</details>",
    ].join("\n");

    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<h1>Plan for Week 2</h1>",
        "<p>See <strong>Week 2</strong> and Sprint &amp; &lt;Q2&gt;.</p>",
        "<ul><li>\u2611 <s>Review Retro</s></li></ul>",
        "<p><strong>Notes for home</strong></p>",
        "<p>Linked Old.</p>",
      ].join("\n"),
      text: [
        "Plan for Week 2",
        "See Week 2 and Sprint & <Q2>.",
        "- [x] Review Retro",
        "Notes for home",
        "Linked Old.",
      ].join("\n\n"),
    });
  });

  it("keeps [[Page links]] literal inside inline code and fenced code blocks", () => {
    const md = "Code `[[Work/Week 2]]` and real [[Work/Week 2]].\n\n```\n[[Work/Week 2]]\n```";
    expect(markdownToFormatted(md)).toEqual({
      html: [
        "<p>Code <code>[[Work/Week 2]]</code> and real Week 2.</p>",
        "<pre><code>[[Work/Week 2]]</code></pre>",
      ].join("\n"),
      text: "Code [[Work/Week 2]] and real Week 2.\n\n[[Work/Week 2]]",
    });
  });
});
