import { describe, expect, it } from "vitest";
import { findInText, matchIndexFrom, replaceAll, replaceOne, stepIndex, type FindOptions } from "../src/editor/find-replace";

const loose: FindOptions = { matchCase: false, wholeWord: false };
const found = (text: string, query: string, opts: FindOptions = loose) =>
  findInText(text, query, opts).map((r) => text.slice(r.from, r.to));

describe("findInText", () => {
  it("by default ignores capitals and Vietnamese accent marks, like Search", () => {
    expect(found("Hòa and hóa and HOA and hoà", "hoa")).toEqual(["Hòa", "hóa", "HOA", "hoà"]);
  });

  it("trims the query and gives nothing for a blank one", () => {
    expect(found("a cat", "  cat ")).toEqual(["cat"]);
    expect(findInText("abc", "   ", loose)).toEqual([]);
  });

  it("with Match case compares exactly, accents included", () => {
    const opts = { matchCase: true, wholeWord: false };
    expect(found("Hòa hòa hoa Hoa", "Hoa", opts)).toEqual(["Hoa"]);
    expect(findInText("Hòa hòa", "hòa", opts)).toEqual([{ from: 4, to: 7 }]);
  });

  it("with Match case still compares in NFC", () => {
    const decomposed = "ho\u0300a"; // "hòa" typed as o + combining grave
    expect(findInText("x hòa", decomposed, { matchCase: true, wholeWord: false })).toEqual([{ from: 2, to: 5 }]);
  });

  it("never returns overlapping matches", () => {
    expect(findInText("aaaa", "aa", loose)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
    expect(findInText("aaaa", "aa", { matchCase: true, wholeWord: false })).toHaveLength(2);
  });

  it("with Whole word skips matches inside longer words, accented letters counting as letters", () => {
    const opts = { matchCase: false, wholeWord: true };
    expect(found("cat, cats, concat, (cat) cat_x cat", "cat", opts)).toEqual(["cat", "cat", "cat"]);
    expect(found("ăn bánh", "an", opts)).toEqual(["ăn"]);
    expect(found("bánh", "an", opts)).toEqual([]);
  });
});

describe("matchIndexFrom and stepIndex", () => {
  const ms = [
    { from: 2, to: 4 },
    { from: 10, to: 12 },
    { from: 20, to: 22 },
  ];

  it("starts from the first match at or after the cursor, wrapping to the first", () => {
    expect(matchIndexFrom(ms, 0)).toBe(0);
    expect(matchIndexFrom(ms, 10)).toBe(1);
    expect(matchIndexFrom(ms, 11)).toBe(2);
    expect(matchIndexFrom(ms, 21)).toBe(0);
    expect(matchIndexFrom([], 5)).toBe(-1);
  });

  it("steps forward and back with wrapping", () => {
    expect(stepIndex(3, 0, 1)).toBe(1);
    expect(stepIndex(3, 2, 1)).toBe(0);
    expect(stepIndex(3, 0, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });
});

describe("replaceOne and replaceAll", () => {
  it("replaces one match and says where to look for the next one", () => {
    expect(replaceOne("a cat sat", { from: 2, to: 5 }, "dog")).toEqual({ doc: "a dog sat", next: 5 });
    expect(replaceOne("a cat sat", { from: 2, to: 5 }, "")).toEqual({ doc: "a  sat", next: 2 });
  });

  it("replaces every match, counting them, with the replacement taken literally", () => {
    const text = "Hòa, hoa and HOA";
    expect(replaceAll(text, findInText(text, "hoa", loose), "$1 & x")).toEqual({ doc: "$1 & x, $1 & x and $1 & x", count: 3 });
    expect(replaceAll("abc", [], "z")).toEqual({ doc: "abc", count: 0 });
  });

  it("does not search inside its own replacements", () => {
    const text = "a a";
    expect(replaceAll(text, findInText(text, "a", loose), "aa").doc).toBe("aa aa");
  });
});
