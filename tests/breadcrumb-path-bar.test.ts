/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import breadcrumbSrc from "../src/ui/Breadcrumb.tsx?raw";
import pageViewSrc from "../src/ui/PageView.tsx?raw";
import appSrc from "../src/ui/App.tsx?raw";
import type { TreeNode } from "../src/core/pages";
import {
  formatDisplayPath,
  resolveBreadcrumbPath,
} from "../src/core/page-paths";

const sampleTree: TreeNode[] = [
  { name: "Inbox", path: "Inbox", hasFile: true, children: [] },
  {
    name: "Work",
    path: "Work",
    hasFile: true,
    children: [
      {
        name: "Week 2",
        path: "Work/Week 2",
        hasFile: true,
        children: [
          {
            name: "Mon",
            path: "Work/Week 2/Mon",
            hasFile: true,
            children: [],
          },
        ],
      },
      {
        name: "Roadmap",
        path: "Work/Roadmap",
        hasFile: true,
        children: [],
      },
    ],
  },
  {
    name: "Học tập",
    path: "Học tập",
    hasFile: true,
    children: [
      {
        name: "Đề cương",
        path: "Học tập/Đề cương",
        hasFile: true,
        children: [],
      },
    ],
  },
];

describe("formatDisplayPath & resolveBreadcrumbPath (Task 070)", () => {
  it("formats paths cleanly with spaced slashes", () => {
    expect(formatDisplayPath("Inbox")).toBe("Inbox");
    expect(formatDisplayPath("Work/Week 2/Mon")).toBe("Work / Week 2 / Mon");
  });

  it("resolves full paths, breadcrumbs, backslashes, wikilinks, .md, suffixes, and single names", () => {
    // Full paths in various pasted formats
    expect(resolveBreadcrumbPath(sampleTree, "Work / Week 2 / Mon")).toBe(
      "Work/Week 2/Mon",
    );
    expect(resolveBreadcrumbPath(sampleTree, "Work\\Week 2\\Mon.md")).toBe(
      "Work/Week 2/Mon",
    );
    expect(resolveBreadcrumbPath(sampleTree, "[[Work/Week 2/Mon|Monday]]")).toBe(
      "Work/Week 2/Mon",
    );
    expect(resolveBreadcrumbPath(sampleTree, "`Work › Week 2 › Mon`")).toBe(
      "Work/Week 2/Mon",
    );

    // Accent- and case-insensitive (including Vietnamese đ -> d)
    expect(resolveBreadcrumbPath(sampleTree, "hoc tap / de cuong")).toBe(
      "Học tập/Đề cương",
    );

    // Exact suffix match
    expect(resolveBreadcrumbPath(sampleTree, "Week 2 / Mon")).toBe(
      "Work/Week 2/Mon",
    );

    // Single-segment page names (top-level & nested leaf)
    expect(resolveBreadcrumbPath(sampleTree, "Inbox")).toBe("Inbox");
    expect(resolveBreadcrumbPath(sampleTree, "roadmap")).toBe("Work/Roadmap");

    // Empty or unknown path -> null
    expect(resolveBreadcrumbPath(sampleTree, "")).toBeNull();
    expect(resolveBreadcrumbPath(sampleTree, "   ")).toBeNull();
    expect(resolveBreadcrumbPath(sampleTree, "Does / Not / Exist")).toBeNull();
  });
});

describe("Editable breadcrumb bar & right-click menu wiring (Task 070)", () => {
  it("wires inline path input, edit icon, right-click menu, and copy/paste callbacks", () => {
    expect(breadcrumbSrc).toContain("formatDisplayPath");
    expect(breadcrumbSrc).toContain("resolveBreadcrumbPath");
    expect(breadcrumbSrc).toContain("breadcrumb-path-input");
    expect(breadcrumbSrc).toContain("breadcrumb-edit-btn");
    expect(breadcrumbSrc).toContain("Copy path");
    expect(breadcrumbSrc).toContain("Copy link");
    expect(breadcrumbSrc).toContain("Edit path");
    expect(pageViewSrc).toContain("onCopyPath");
    expect(appSrc).toContain("Copied path.");
  });
});
