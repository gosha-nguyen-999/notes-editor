import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

describe("Floating table action menu (Task 067)", () => {
  it("positions .cm-table-actions as a hidden-by-default floating overlay shown on hover or editing", () => {
    const css = readFileSync(resolve(root, "src/ui/App.css"), "utf8");

    const wrapMatch = /\.cm-table-wrap\s*\{[^}]*\}/.exec(css);
    expect(wrapMatch?.[0]).toContain("position: relative");

    const actionsMatch = /\.cm-table-actions\s*\{[^}]*\}/.exec(css);
    expect(actionsMatch).not.toBeNull();
    const actionsBlock = actionsMatch![0];
    expect(actionsBlock).toContain("position: absolute");
    expect(actionsBlock).toContain("opacity: 0");
    expect(actionsBlock).toContain("pointer-events: none");

    // Hover bridge so moving pointer from table to floating pill never drops hover
    expect(css).toMatch(/\.cm-table-actions::before\s*\{[^}]*content:\s*""/);

    // Revealed on hover and editing/focus-within
    expect(css).toContain(".cm-table-wrap:hover .cm-table-actions");
    expect(css).toContain(".cm-table-wrap.is-editing .cm-table-actions");
    expect(css).toMatch(/\.cm-table-action-sep\s*\{/);
  });

  it("wires is-editing state, toolbar semantics, and separator in tables-extension.ts", () => {
    const src = readFileSync(
      resolve(root, "src/editor/tables-extension.ts"),
      "utf8",
    );
    expect(src).toContain("is-editing");
    expect(src).toContain("cm-table-action-sep");
    expect(src).toContain('setAttribute("role", "toolbar")');
  });
});
