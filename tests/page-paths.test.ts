import { describe, expect, it } from "vitest";
import type { TreeNode } from "../src/core/pages";
import { PageError } from "../src/core/pages";
import { countSubPages, dropInside, isSameOrInside, pageErrorMessage, remapPath, remapPaths } from "../src/core/page-paths";

describe("isSameOrInside", () => {
  it("matches the page itself and pages below it", () => {
    expect(isSameOrInside("Work", "Work")).toBe(true);
    expect(isSameOrInside("Work/Week 2", "Work")).toBe(true);
    expect(isSameOrInside("Work/Week 2/Deep", "Work")).toBe(true);
  });

  it("compares whole names, not text prefixes", () => {
    expect(isSameOrInside("Workshop", "Work")).toBe(false);
    expect(isSameOrInside("Workshop/A", "Work")).toBe(false);
    expect(isSameOrInside("Work", "Work/Week 2")).toBe(false);
    expect(isSameOrInside("home", "Work")).toBe(false);
  });
});

describe("remapPath", () => {
  it("moves the page itself and pages below it", () => {
    expect(remapPath("Work", "Work", "Job")).toBe("Job");
    expect(remapPath("Work/Week 2", "Work", "Job")).toBe("Job/Week 2");
    expect(remapPath("Work/Week 2", "Work", "home/Work")).toBe("home/Work/Week 2");
    expect(remapPath("Work/Week 2/Deep", "Work/Week 2", "Week 2")).toBe("Week 2/Deep");
  });

  it("leaves other pages alone", () => {
    expect(remapPath("Workshop", "Work", "Job")).toBe("Workshop");
    expect(remapPath("home", "Work", "Job")).toBe("home");
  });
});

describe("remapPaths", () => {
  it("returns a new set with the paths moved", () => {
    const given = new Set(["Work", "Work/Week 2", "Workshop", "home"]);
    const result = remapPaths(given, "Work", "Job");
    expect([...result].sort()).toEqual(["Job", "Job/Week 2", "Workshop", "home"]);
    expect([...given].sort()).toEqual(["Work", "Work/Week 2", "Workshop", "home"]);
  });
});

describe("dropInside", () => {
  it("removes the page and everything below it, and returns a new set", () => {
    const given = new Set(["Work", "Work/Week 2", "Workshop", "home"]);
    const result = dropInside(given, "Work");
    expect([...result].sort()).toEqual(["Workshop", "home"]);
    expect(given.size).toBe(4);
  });
});

describe("countSubPages", () => {
  const node = (path: string, children: TreeNode[] = []): TreeNode => ({
    name: path.slice(path.lastIndexOf("/") + 1),
    path,
    hasFile: true,
    children,
  });
  const tree = [
    node("home"),
    node("Work", [node("Work/Week 2", [node("Work/Week 2/Deep")]), node("Work/Week 10")]),
  ];

  it("counts pages at every level below a page", () => {
    expect(countSubPages(tree, "Work")).toBe(3);
    expect(countSubPages(tree, "Work/Week 2")).toBe(1);
    expect(countSubPages(tree, "home")).toBe(0);
  });

  it("is 0 for a page that isn't in the tree", () => {
    expect(countSubPages(tree, "Nope")).toBe(0);
  });
});

describe("pageErrorMessage", () => {
  const err = (code: PageError["code"], extra: Partial<PageError> = {}) => Object.assign(new PageError(code, code), extra);

  it("explains invalid names", () => {
    expect(pageErrorMessage(err("invalid-name", { nameError: "empty" }))).toBe("Enter a name.");
    expect(pageErrorMessage(err("invalid-name", { nameError: "leading-dot" }))).toBe("A name can't start with a dot.");
    expect(pageErrorMessage(err("invalid-name", { nameError: "reserved" }))).toBe(
      "This name is reserved by Windows. Choose another name.",
    );
    expect(pageErrorMessage(err("invalid-name", { nameError: "forbidden-char", char: ":" }))).toBe(
      'A name can\'t contain ":".',
    );
  });

  it("describes control characters in words", () => {
    expect(pageErrorMessage(err("invalid-name", { nameError: "forbidden-char", char: "\t" }))).toBe(
      "A name can't contain tabs or other control characters.",
    );
  });

  it("names the page it clashes with", () => {
    expect(pageErrorMessage(err("clash", { clashWith: "Notes" }))).toBe('A page named "Notes" already exists here.');
  });

  it("explains the other page errors", () => {
    expect(pageErrorMessage(err("into-itself"))).toBe("A page can't be moved into itself or its sub-pages.");
    expect(pageErrorMessage(err("not-found"))).toBe("This page no longer exists.");
  });

  it("has a plain message for anything else", () => {
    expect(pageErrorMessage(new Error("disk full"))).toBe("Something went wrong. Try again.");
    expect(pageErrorMessage("oops")).toBe("Something went wrong. Try again.");
  });
});
