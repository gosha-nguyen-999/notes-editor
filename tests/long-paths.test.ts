import { describe, expect, it } from "vitest";
import { WINDOWS_MAX_PATH, displayRoot, isLongWindowsPath, longPaths, windowsPathLength } from "../src/core/long-paths";

describe("windowsPathLength", () => {
  it("counts the folder, one separator and the page file", () => {
    expect(windowsPathLength("C:\\Notes", "Work/Week 2.md")).toBe("C:\\Notes\\Work\\Week 2.md".length);
    expect(windowsPathLength("C:\\Notes\\", "/a.md")).toBe("C:\\Notes\\a.md".length);
    expect(windowsPathLength("C:\\Notes", "")).toBe(8);
  });

  it("counts UTF-16 units, so emoji count twice and Vietnamese letters once (NFC)", () => {
    expect(windowsPathLength("C:\\N", "😀.md")).toBe(4 + 1 + 5);
    expect(windowsPathLength("C:\\N", "Hòa.md")).toBe(4 + 1 + 6);
  });
});

describe("isLongWindowsPath and longPaths", () => {
  const root = "C:\\Users\\me\\Notes";
  const fill = (n: number) => "a".repeat(n - root.length - 1 - 3) + ".md"; // a rel path giving a full length of n

  it(`allows up to ${WINDOWS_MAX_PATH} characters`, () => {
    expect(WINDOWS_MAX_PATH).toBe(259);
    expect(windowsPathLength(root, fill(259))).toBe(259);
    expect(isLongWindowsPath(root, fill(259))).toBe(false);
    expect(isLongWindowsPath(root, fill(260))).toBe(true);
  });

  it("lists the long ones, longest first, then by path", () => {
    const a = fill(300);
    const b = fill(270);
    const c = "x/" + fill(270).slice(2);
    const d = "short.md";
    expect(longPaths(root, [d, b, a, c])).toEqual([
      { path: a, length: 300 },
      { path: b, length: 270 },
      { path: c, length: 270 },
    ]);
    expect(longPaths(root, [d])).toEqual([]);
  });
});

describe("displayRoot", () => {
  it("hides the long-path prefixes Windows uses internally", () => {
    expect(displayRoot("\\\\?\\C:\\Notes")).toBe("C:\\Notes");
    expect(displayRoot("\\\\?\\UNC\\server\\share\\Notes")).toBe("\\\\server\\share\\Notes");
    expect(displayRoot("D:\\Notes")).toBe("D:\\Notes");
  });
});
