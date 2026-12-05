import { describe, expect, it } from "vitest";
import { findMatches, makeSnippet, searchPages, type PageText } from "../src/core/search";

describe("findMatches", () => {
  it("finds every match, ignoring capitals and accents, with positions in the original text", () => {
    const text = "Hòa and HOA and hóa, not hoang";
    expect(findMatches(text, "hoa")).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
      { from: 16, to: 19 },
      { from: 25, to: 28 },
    ]);
    expect(text.slice(16, 19)).toBe("hóa");
  });

  it("matches accented queries against plain text and đ against d", () => {
    expect(findMatches("Da Lat", "Đà")).toEqual([{ from: 0, to: 2 }]);
    expect(findMatches("đường", "duong")).toEqual([{ from: 0, to: 5 }]);
  });

  it("maps positions correctly in decomposed text", () => {
    const text = "xhòa y"; // "hòa" written as o + combining grave
    expect(findMatches(text, "hoa")).toEqual([{ from: 1, to: 5 }]);
  });

  it("keeps positions right after emoji and other wide characters", () => {
    const text = "🙂 note 🙂 Note";
    const m = findMatches(text, "note");
    expect(m.map((r) => text.slice(r.from, r.to))).toEqual(["note", "Note"]);
  });

  it("matches the query as one phrase, spaces included", () => {
    expect(findMatches("week 2 and week  2", "week 2")).toEqual([{ from: 0, to: 6 }]);
  });

  it("does not overlap matches", () => {
    expect(findMatches("aaaa", "aa")).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
  });

  it("finds nothing for a blank query", () => {
    expect(findMatches("anything", "")).toEqual([]);
    expect(findMatches("anything", "  ")).toEqual([]);
  });

  it("trims the query", () => {
    expect(findMatches("a cat", "  cat ")).toEqual([{ from: 2, to: 5 }]);
  });
});

describe("makeSnippet", () => {
  it("gives the whole line when it is short, with the match inside it", () => {
    const text = "first line\n- [ ] buy milk today\nlast";
    const from = text.indexOf("milk");
    expect(makeSnippet(text, { from, to: from + 4 })).toEqual({
      text: "- [ ] buy milk today",
      from: 10,
      to: 14,
      line: 2,
    });
  });

  it("cuts a long line around the match with … at the cut ends", () => {
    const line = `${"a".repeat(100)} MATCH ${"b".repeat(100)}`;
    const from = line.indexOf("MATCH");
    const s = makeSnippet(line, { from, to: from + 5 });
    expect(s.text.startsWith("…")).toBe(true);
    expect(s.text.endsWith("…")).toBe(true);
    expect(s.text.slice(s.from, s.to)).toBe("MATCH");
    expect(s.text.length).toBeLessThanOrEqual(82); // 80 characters plus the two …
    expect(s.line).toBe(1);
  });

  it("does not add … at the line's real start or end", () => {
    const line = `MATCH ${"b".repeat(200)}`;
    const s = makeSnippet(line, { from: 0, to: 5 });
    expect(s.text.startsWith("…")).toBe(false);
    expect(s.text.endsWith("…")).toBe(true);
    expect(s.text.slice(s.from, s.to)).toBe("MATCH");
  });
});

describe("searchPages", () => {
  const pages: PageText[] = [
    { path: "Archive/Old", text: "nothing here" },
    { path: "home", text: "Hòa said hi\nand hoa again\nhoa\nhoa" },
    { path: "Hòa Bình", text: "travel notes" },
    { path: "Work/Week 2", text: "plain" },
  ];

  it("lists pages whose title or text matches; title matches first, then the given order", () => {
    expect(searchPages(pages, "hoa").map((r) => r.path)).toEqual(["Hòa Bình", "home"]);
  });

  it("counts matches in the text and gives the first few as snippets", () => {
    const home = searchPages(pages, "hoa").find((r) => r.path === "home")!;
    expect(home.titleMatch).toBe(false);
    expect(home.matchCount).toBe(4);
    expect(home.matches).toHaveLength(4);
    expect(home.snippets).toHaveLength(3);
    expect(home.snippets[0]).toEqual({ text: "Hòa said hi", from: 0, to: 3, line: 1 });
    expect(home.snippets[1].line).toBe(2);
  });

  it("matches the page name only, not its parents", () => {
    expect(searchPages(pages, "work")).toEqual([]);
    const r = searchPages(pages, "week");
    expect(r).toEqual([{ path: "Work/Week 2", titleMatch: true, matchCount: 0, matches: [], snippets: [] }]);
  });

  it("gives nothing for a blank query", () => {
    expect(searchPages(pages, " ")).toEqual([]);
  });
});
