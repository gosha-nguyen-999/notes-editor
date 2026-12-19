/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import breadcrumbSrc from "../src/ui/Breadcrumb.tsx?raw";
import { breadcrumb, collapseBreadcrumb } from "../src/core/tree-view";

describe("collapseBreadcrumb (Task 071)", () => {
  it("keeps up to 3 levels uncollapsed on desktop and collapses middle ancestors for 4+ levels", () => {
    expect(collapseBreadcrumb(breadcrumb("Home"), false)).toEqual({
      leading: [],
      hidden: [],
      trailing: [{ name: "Home", path: "Home" }],
    });

    expect(collapseBreadcrumb(breadcrumb("A/B/C"), false)).toEqual({
      leading: [],
      hidden: [],
      trailing: [
        { name: "A", path: "A" },
        { name: "B", path: "A/B" },
        { name: "C", path: "A/B/C" },
      ],
    });

    expect(collapseBreadcrumb(breadcrumb("A/B/C/D/E"), false)).toEqual({
      leading: [{ name: "A", path: "A" }],
      hidden: [
        { name: "B", path: "A/B" },
        { name: "C", path: "A/B/C" },
      ],
      trailing: [
        { name: "D", path: "A/B/C/D" },
        { name: "E", path: "A/B/C/D/E" },
      ],
    });
  });

  it("keeps up to 2 levels uncollapsed on mobile (narrow) and collapses all ancestors into … for 3+ levels", () => {
    expect(collapseBreadcrumb(breadcrumb("A/B"), true)).toEqual({
      leading: [],
      hidden: [],
      trailing: [
        { name: "A", path: "A" },
        { name: "B", path: "A/B" },
      ],
    });

    expect(collapseBreadcrumb(breadcrumb("A/B/C/D"), true)).toEqual({
      leading: [],
      hidden: [
        { name: "A", path: "A" },
        { name: "B", path: "A/B" },
        { name: "C", path: "A/B/C" },
      ],
      trailing: [{ name: "D", path: "A/B/C/D" }],
    });
  });
});

describe("Single-line breadcrumb wiring (Task 071)", () => {
  it("uses collapseBreadcrumb and renders an ancestor menu from … on desktop and narrow screens", () => {
    expect(breadcrumbSrc).toContain("collapseBreadcrumb");
    expect(breadcrumbSrc).toContain("breadcrumb-ellipsis-menu");
    expect(breadcrumbSrc).toContain("bottom-sheet");
    expect(breadcrumbSrc).not.toContain("setExpanded(true)");
  });
});
