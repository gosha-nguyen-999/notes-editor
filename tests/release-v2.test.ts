import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { PageStore } from "../src/core/pages";
import { markdownToFormatted } from "../src/editor/copy-formatted";

describe("V2 release version", () => {
  it("bumps the app version to 0.2.0", () => {
    expect(pkg.version).toBe("0.2.0");
  });
});

describe("V2 polish items", () => {
  it("PageStore.readMany skips missing pages in the batch readManyText path too", async () => {
    const baseFs = new MemoryFileSystem({
      "Home.md": "hello",
      "Work/Week 2.md": "week 2",
    });
    const batchFs = Object.assign(Object.create(Object.getPrototypeOf(baseFs)), baseFs, {
      async readManyText(paths: string[]): Promise<Record<string, string>> {
        const out: Record<string, string> = {};
        for (const p of paths) {
          if ((await baseFs.exists(p)) === "file") {
            out[p] = await baseFs.readText(p);
          }
        }
        return out;
      },
    });

    const store = new PageStore(batchFs);
    const result = await store.readMany(["Home", "Missing", "Work/Week 2"]);
    expect(result.get("Home")).toBe("hello");
    expect(result.get("Work/Week 2")).toBe("week 2");
    expect(result.has("Missing")).toBe(false);
  });

  it("renderList indents continuation lines of multi-line list items in plain-text output", () => {
    const bullet = markdownToFormatted("- First line\nsecond line\n- Next item");
    expect(bullet.text).toBe("- First line\n  second line\n- Next item");

    const ordered = markdownToFormatted("1. Step one\ndetail line\n2. Step two");
    expect(ordered.text).toBe("1. Step one\n   detail line\n2. Step two");

    const check = markdownToFormatted("- [ ] Task one\nmore details");
    expect(check.text).toBe("- [ ] Task one\n      more details");

    const nested = markdownToFormatted("- Parent\n  - Child line 1\n  child line 2");
    expect(nested.text).toBe("- Parent\n  - Child line 1\n    child line 2");
  });
});
