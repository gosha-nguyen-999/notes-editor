import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  clearRecent,
  emptyDeviceState,
  forgetInside,
  parseDeviceState,
  pruneToTree,
  recordRecent,
  remapInside,
  removeRecent,
  serializeDeviceState,
} from "../src/core/device-state";
import { cleanSnippet, formatBreadcrumbTail } from "../src/core/search";
import { MemoryFileSystem } from "../src/core/memory-fs";
import { importNotionZip } from "../src/core/notion-import";
import type { TreeNode } from "../src/core/pages";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

describe("Explicit Recent tracking in DeviceState", () => {
  it("omits recent in emptyDeviceState and records, deduplicates, and caps explicit opens", () => {
    const empty = emptyDeviceState();
    expect("recent" in empty).toBe(false);

    let s = recordRecent(empty, "Home");
    s = recordRecent(s, "Work/V2");
    s = recordRecent(s, "Home"); // moves to front without duplicating
    expect(s.recent).toEqual(["Home", "Work/V2"]);

    // Caps to limit (default 10)
    for (let i = 1; i <= 12; i++) {
      s = recordRecent(s, `Note ${i}`);
    }
    expect(s.recent).toHaveLength(10);
    expect(s.recent![0]).toBe("Note 12");
    expect(s.recent![9]).toBe("Note 3");
  });

  it("removes single entries, clears all, and round-trips through JSON", () => {
    let s = recordRecent(recordRecent(emptyDeviceState(), "A"), "B");
    expect(parseDeviceState(serializeDeviceState(s)).recent).toEqual(["B", "A"]);

    s = removeRecent(s, "B");
    expect(s.recent).toEqual(["A"]);

    s = removeRecent(s, "A");
    expect("recent" in s).toBe(false);

    const s2 = recordRecent(emptyDeviceState(), "X");
    const cleared = clearRecent(s2);
    expect("recent" in cleared).toBe(false);
  });

  it("remaps, forgets, and prunes recent entries on rename, delete, and tree sync", () => {
    const tree = [node("Home"), node("Projects", [node("Projects/V2")])];
    let s = recordRecent(recordRecent(emptyDeviceState(), "Work/V2"), "Home");

    const renamed = remapInside(s, "Work", "Projects");
    expect(renamed.recent).toEqual(["Home", "Projects/V2"]);

    const forgotten = forgetInside(s, "Work");
    expect(forgotten.recent).toEqual(["Home"]);

    const pruned = pruneToTree(
      recordRecent(renamed, "Deleted/Old"),
      tree,
    );
    expect(pruned.recent).toEqual(["Home", "Projects/V2"]);
  });
});

describe("Search breadcrumb tail & enhanced cleanSnippet", () => {
  it("formatBreadcrumbTail keeps the nearest parent folders", () => {
    expect(formatBreadcrumbTail("")).toBe("");
    expect(formatBreadcrumbTail("Work")).toBe("Work");
    expect(formatBreadcrumbTail("Work/Projects/Notes")).toBe(
      "Work › Projects › Notes",
    );
    expect(
      formatBreadcrumbTail(
        "Imported from Notion/Private & Shared/For me/Jobseeking/Blogging/Topics for writing/AI and product",
      ),
    ).toBe("… › Blogging › Topics for writing › AI and product");
    expect(formatBreadcrumbTail("A/B/C/D", 2)).toBe("… › C › D");
  });

  it("cleanSnippet strips leading heading markers and trailing unmatched ]] cleanly", () => {
    const heading = cleanSnippet({
      text: "## Roadmap V2",
      from: 11,
      to: 13,
      line: 1,
    });
    expect(heading.text).toBe("Roadmap V2");
    expect(heading.text.slice(heading.from, heading.to)).toBe("V2");

    const truncatedWiki = cleanSnippet({
      text: "…Topics/AI/V2/V2 - dense]]",
      from: 11,
      to: 13,
      line: 4,
    });
    expect(truncatedWiki.text.endsWith("]]")).toBe(false);
    expect(truncatedWiki.text.slice(truncatedWiki.from, truncatedWiki.to)).toBe(
      "V2",
    );
  });
});

describe("Notion numbered-list import", () => {
  it("preserves <ol start> and merges consecutive <ol> blocks in Notion HTML exports", async () => {
    const id = "11112222333344445555666677778888";
    const html = [
      "<html><body><article><header><h1 class=\"page-title\">Plan</h1></header><div class=\"page-body\">",
      "<ol start=\"1\"><li>Solution<ol start=\"1\"><li>First sub</li></ol><ol start=\"2\"><li>Second sub</li></ol></li></ol>",
      "<ol start=\"2\"><li>Result &amp; potential</li></ol>",
      "<ol start=\"3\"><li>Next step</li></ol>",
      "</div></article></body></html>",
    ].join("");

    const zipBytes = zipSync({
      [`Plan ${id}.html`]: strToU8(html),
    });

    const fs = new MemoryFileSystem();
    await importNotionZip({ fs, zipBytes });
    const md = await fs.readText("Imported from Notion/Plan.md");
    expect(md).toContain(
      "1. Solution\n\t1. First sub\n\t2. Second sub\n2. Result & potential\n3. Next step",
    );
  });

  it("renumbers lazy 1. / 1. / 1. nested ordered lists in Notion Markdown exports (outside code fences)", async () => {
    const id = "99998888777766665555444433332222";
    const inputMd = [
      "# Ideas",
      "",
      "1. Solution",
      "    1. Rework the system",
      "        1. clear value differentiation",
      "        1. changed the underlying engine",
      "    1. Ship fast",
      "1. Result & potential",
      "    1. Initial impact",
      "    1. Long-term upside",
      "",
      "```md",
      "1. Keep lazy numbering in code fence",
      "1. Still one",
      "```",
    ].join("\n");

    const zipBytes = zipSync({
      [`Ideas ${id}.md`]: strToU8(inputMd),
    });

    const fs = new MemoryFileSystem();
    await importNotionZip({ fs, zipBytes });
    const md = await fs.readText("Imported from Notion/Ideas.md");
    expect(md).toContain(
      [
        "1. Solution",
        "\t1. Rework the system",
        "\t\t1. clear value differentiation",
        "\t\t2. changed the underlying engine",
        "\t2. Ship fast",
        "2. Result & potential",
        "\t1. Initial impact",
        "\t2. Long-term upside",
      ].join("\n"),
    );
    expect(md).toContain(
      "```md\n1. Keep lazy numbering in code fence\n1. Still one\n```",
    );
  });
});
