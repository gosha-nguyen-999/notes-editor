import { describe, expect, it } from "vitest";
import { mergeText } from "../src/core/merge";

const L = (...lines: string[]) => lines.join("\n") + "\n";

describe("mergeText: simple cases", () => {
  it("takes the side that changed when only one did", () => {
    const base = L("a", "b");
    expect(mergeText(base, L("a", "B"), base)).toBe(L("a", "B"));
    expect(mergeText(base, base, L("A", "b"))).toBe(L("A", "b"));
    expect(mergeText(base, base, base)).toBe(base);
  });

  it("accepts the same change made on both sides", () => {
    expect(mergeText(L("a", "b"), L("a", "X"), L("a", "X"))).toBe(L("a", "X"));
  });
});

describe("mergeText: changes on different lines merge", () => {
  const base = L("# Groceries", "- milk", "- eggs", "- bread", "- rice", "- tea");

  it("merges edits to lines far apart", () => {
    expect(mergeText(base, L("# Groceries", "- oat milk", "- eggs", "- bread", "- rice", "- tea"), L("# Groceries", "- milk", "- eggs", "- bread", "- rice", "- green tea"))).toBe(
      L("# Groceries", "- oat milk", "- eggs", "- bread", "- rice", "- green tea"),
    );
  });

  it("merges additions in different places", () => {
    expect(mergeText(base, L("# Groceries", "- milk", "- eggs", "- bread", "- rice", "- tea", "- coffee"), L("# Groceries", "- butter", "- milk", "- eggs", "- bread", "- rice", "- tea"))).toBe(
      L("# Groceries", "- butter", "- milk", "- eggs", "- bread", "- rice", "- tea", "- coffee"),
    );
  });

  it("merges a deletion with an edit elsewhere", () => {
    expect(mergeText(base, L("# Groceries", "- eggs", "- bread", "- rice", "- tea"), L("# Groceries", "- milk", "- eggs", "- bread", "- rice", "- chai"))).toBe(
      L("# Groceries", "- eggs", "- bread", "- rice", "- chai"),
    );
  });

  it("merges checkbox ticks on different items of a long checklist", () => {
    const items = Array.from({ length: 20 }, (_, i) => `- [ ] item ${i}`);
    const tick = (list: string[], i: number) => list.map((x, k) => (k === i ? x.replace("[ ]", "[x]") : x));
    expect(mergeText(L(...items), L(...tick(items, 2)), L(...tick(items, 15)))).toBe(L(...tick(tick(items, 2), 15)));
  });

  it("handles Vietnamese text and a missing final newline", () => {
    const base = "Hòa\nmột\nhai\nba\nbốn";
    expect(mergeText(base, "Hòa bình\nmột\nhai\nba\nbốn", "Hòa\nmột\nhai\nba\nbốn năm")).toBe("Hòa bình\nmột\nhai\nba\nbốn năm");
  });
});

describe("mergeText: changes to the same lines conflict", () => {
  const base = L("one", "two", "three", "four", "five");

  it("gives null when both sides edited the same line differently", () => {
    expect(mergeText(base, L("one", "TWO", "three", "four", "five"), L("one", "2", "three", "four", "five"))).toBe(null);
  });

  it("gives null when one side edited a line the other deleted", () => {
    expect(mergeText(base, L("one", "TWO", "three", "four", "five"), L("one", "three", "four", "five"))).toBe(null);
  });

  it("gives null when both sides added different text at the same place", () => {
    expect(mergeText(base, L("one", "two", "three", "mine", "four", "five"), L("one", "two", "three", "theirs", "four", "five"))).toBe(null);
  });

  it("gives null for completely rewritten pages", () => {
    expect(mergeText(L("a", "b"), L("x", "y"), L("p", "q"))).toBe(null);
  });
});
