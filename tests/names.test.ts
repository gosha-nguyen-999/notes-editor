import { describe, expect, it } from "vitest";
import { cleanPageName, compareNatural, findClash, MAX_NAME_BYTES } from "../src/core/names";

const bytes = (s: string) => new TextEncoder().encode(s).length;
const okName = (input: string) => {
  const r = cleanPageName(input);
  if (!r.ok) throw new Error(`expected ok for ${JSON.stringify(input)}, got ${r.error}`);
  return r;
};

describe("cleanPageName: valid names", () => {
  it("keeps a normal name", () => {
    expect(cleanPageName("Shopping list")).toEqual({ ok: true, name: "Shopping list", trimmed: false });
  });

  it("allows Vietnamese and emoji", () => {
    expect(okName("🍜 Phở bò").name).toBe("🍜 Phở bò");
  });

  it("normalises to NFC", () => {
    const nfd = "Tiếng Việt";
    const r = okName(nfd);
    expect(r.name).toBe("Tiếng Việt");
    expect(r.name).toBe(r.name.normalize("NFC"));
  });

  it("removes trailing dots and spaces", () => {
    expect(okName("Plans. . ").name).toBe("Plans");
  });

  it("allows names that only look reserved", () => {
    expect(okName("Console").name).toBe("Console");
    expect(okName("COM10").name).toBe("COM10");
  });
});

describe("cleanPageName: invalid names", () => {
  it.each(["", "   ", "...", " . "])("rejects empty %j", (input) => {
    expect(cleanPageName(input)).toMatchObject({ ok: false, error: "empty" });
  });

  it("rejects a leading dot", () => {
    expect(cleanPageName(".hidden")).toMatchObject({ ok: false, error: "leading-dot" });
  });

  it.each(["/", "\\", ":", "*", "?", '"', "<", ">", "|"])("rejects %j", (ch) => {
    expect(cleanPageName(`a${ch}b`)).toEqual({ ok: false, error: "forbidden-char", char: ch });
  });

  it("rejects control characters", () => {
    expect(cleanPageName("a\tb")).toEqual({ ok: false, error: "forbidden-char", char: "\t" });
  });

  it.each(["CON", "con", "Prn", "AUX", "nul", "COM1", "com9", "LPT1", "lpt9", "CON."])(
    "rejects reserved %j",
    (input) => {
      expect(cleanPageName(input)).toMatchObject({ ok: false, error: "reserved" });
    },
  );
});

describe("cleanPageName: length limit", () => {
  it("has the right limit", () => {
    expect(MAX_NAME_BYTES).toBe(252);
  });

  it("trims long ASCII names", () => {
    const r = okName("a".repeat(300));
    expect(r.name).toBe("a".repeat(252));
    expect(r.trimmed).toBe(true);
  });

  it("trims Vietnamese at a whole character", () => {
    const r = okName("ệ".repeat(100)); // 3 bytes each = 300 bytes
    expect(r.name).toBe("ệ".repeat(84));
    expect(bytes(r.name)).toBe(252);
  });

  it("never cuts an emoji sequence", () => {
    const family = "👨‍👩‍👧"; // 18 bytes
    const r = okName(family.repeat(20));
    expect(r.name).toBe(family.repeat(14));
    expect(bytes(r.name)).toBeLessThanOrEqual(MAX_NAME_BYTES);
  });

  it("removes a trailing space left by trimming", () => {
    const r = okName("a".repeat(251) + " bc");
    expect(r.name).toBe("a".repeat(251));
    expect(r.trimmed).toBe(true);
  });

  it("does not mark short names as trimmed", () => {
    expect(okName("a".repeat(252)).trimmed).toBe(false);
  });
});

describe("findClash", () => {
  it("finds a clash that differs only by capitals", () => {
    expect(findClash("notes", ["Notes", "Other"])).toBe("Notes");
  });

  it("compares after NFC", () => {
    const nfd = "Việt";
    expect(findClash(nfd, ["việt"])).toBe("việt");
  });

  it("allows changing only your own capitals", () => {
    expect(findClash("NOTES", ["Notes", "Other"], "Notes")).toBeNull();
  });

  it("still clashes with another page when renaming", () => {
    expect(findClash("other", ["Notes", "Other"], "Notes")).toBe("Other");
  });

  it("returns null when there is no clash", () => {
    expect(findClash("New", ["Notes", "Other"])).toBeNull();
  });
});

describe("compareNatural", () => {
  it("sorts numbers naturally", () => {
    expect(["Week 10", "Week 2", "week 1"].sort(compareNatural)).toEqual(["week 1", "Week 2", "Week 10"]);
  });

  it("ignores capitals", () => {
    expect(["b", "A", "c"].sort(compareNatural)).toEqual(["A", "b", "c"]);
  });

  it("is stable for names equal except capitals", () => {
    const a = ["note", "Note"].sort(compareNatural);
    const b = ["Note", "note"].sort(compareNatural);
    expect(a).toEqual(b);
  });
});
