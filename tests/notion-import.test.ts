import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_BYTES } from "../src/core/attachments";
import { MemoryFileSystem } from "../src/core/memory-fs";
import {
  cleanImportedTitle,
  importNotionZip,
  notionHtmlToMarkdown,
  stripNotionId,
  type NotionConvertContext,
} from "../src/core/notion-import";
import { PageStore } from "../src/core/pages";

/** Minimal zero-dependency ZIP builder (STORE method 0, UTF-8 flag bit 11, standard CRC-32) for synthetic test fixtures. */
function buildTestZip(entries: Record<string, string | Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (data: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
      c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBytes = encoder.encode(name);
    const dataBytes = typeof content === "string" ? encoder.encode(content) : content;
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, Object.keys(entries).length, true);
  ev.setUint16(10, Object.keys(entries).length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

const SAMPLE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
const SAMPLE_PDF = new TextEncoder().encode("%PDF-1.4 sample");

describe("stripNotionId & cleanImportedTitle", () => {
  it("strips 32-hex Notion IDs and keeps normal titles untouched", () => {
    expect(stripNotionId("Work 1a2b3c4d5e6f78901a2b3c4d5e6f7890")).toEqual({
      title: "Work",
      notionId: "1a2b3c4d5e6f78901a2b3c4d5e6f7890",
    });
    expect(stripNotionId("Week 2")).toEqual({
      title: "Week 2",
      notionId: null,
    });
    expect(stripNotionId("Short abcdef12")).toEqual({
      title: "Short abcdef12",
      notionId: null,
    });
  });

  it("cleans forbidden chars, NFC Vietnamese, reserved names, and 255-byte limit", () => {
    expect(cleanImportedTitle("Q4: Plan / Review?")).toBe("Q4- Plan - Review-");
    expect(cleanImportedTitle("O\u0302n luye\u0323\u0302n")).toBe("\u00d4n luy\u1ec7n");
    expect(cleanImportedTitle("CON")).toBe("Untitled");
    expect(cleanImportedTitle("   ...  ")).toBe("Untitled");

    const veryLong = "Phở ".repeat(100);
    const cleaned = cleanImportedTitle(veryLong);
    expect(new TextEncoder().encode(`${cleaned}.md`).byteLength).toBeLessThanOrEqual(255);
  });
});

describe("notionHtmlToMarkdown", () => {
  it("converts headings, toggles, nested checkboxes, inline styles, code blocks, links, images, and tables", () => {
    const html = `<!DOCTYPE html><html><head><title>Week 2</title><style>body{color:red}</style></head><body>
      <article class="page">
        <header><h1 class="page-title">Week 2</h1></header>
        <div class="page-body">
          <h2>Checklist &amp; Notes</h2>
          <p>See <strong>bold</strong>, <em>italic</em>, <s>old</s>, <code>code</code>, and <a href="Week%201%20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.html">Week 1</a> plus <a href="https://example.com">Docs</a>.</p>
          <ul class="to-do-list">
            <li><div class="checkbox checkbox-on"></div><span class="to-do-children-checked">Done task</span>
              <ul class="to-do-list">
                <li><div class="checkbox checkbox-off"></div><span class="to-do-children-unchecked">Sub task</span></li>
              </ul>
            </li>
          </ul>
          <ul class="toggle">
            <li><details><summary>Ideas</summary><p>Nested thought</p></details></li>
          </ul>
          <pre><code class="language-ts">const x = 1 &lt; 2;</code></pre>
          <figure class="image"><img src="Week%202%20bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/board.png" alt="Board" /></figure>
          <p><a href="Week%202%20bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/spec.pdf">Sprint Spec</a></p>
          <hr/>
          <table><thead><tr><th>Item</th><th>Status</th></tr></thead><tbody><tr><td>Sync</td><td>OK</td></tr></tbody></table>
        </div>
      </article>
    </body></html>`;

    const importedAssets: string[] = [];
    const ctx: NotionConvertContext = {
      pagePath: "Imported from Notion/Work/Week 2",
      resolvePageLink: (href) =>
        href.includes("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
          ? "Imported from Notion/Work/Week 1"
          : null,
      importAsset: (src) => {
        importedAssets.push(src);
        const last = src.split("/").pop() ?? "file";
        return last;
      },
    };

    const md = notionHtmlToMarkdown(html, ctx);
    expect(md).toContain("# Week 2");
    expect(md).toContain("## Checklist & Notes");
    expect(md).toContain("**bold**");
    expect(md).toContain("*italic*");
    expect(md).toContain("~~old~~");
    expect(md).toContain("`code`");
    expect(md).toContain("[[Imported from Notion/Work/Week 1]]");
    expect(md).toContain("[Docs](https://example.com)");
    expect(md).toContain("- [x] Done task\n  - [ ] Sub task");
    expect(md).toContain("<details>\n<summary>Ideas</summary>\n\nNested thought\n\n</details>");
    expect(md).toContain("```ts\nconst x = 1 < 2;\n```");
    expect(md).toContain("![Board](Week%202/.assets/board.png)");
    expect(md).toContain("[Sprint Spec](Week%202/.assets/spec.pdf)");
    expect(md).toContain("---");
    expect(md).toContain("| Item | Status |");
    expect(md).toContain("| Sync | OK |");
    expect(importedAssets).toHaveLength(2);
  });
});

describe("importNotionZip", () => {
  it("imports a nested-zip HTML Notion export with pages, toggles, [[Page links]], images, and attachments safely", async () => {
    const workId = "11111111111111111111111111111111";
    const week1Id = "22222222222222222222222222222222";
    const week2Id = "33333333333333333333333333333333";

    const innerZip = buildTestZip({
      [`Export-root/Work ${workId}.html`]: `<article><header><h1 class="page-title">Work</h1></header><div class="page-body"><p>Top page linking to <a href="Work%20${workId}/Week%202%20${week2Id}.html">Week 2</a></p></div></article>`,
      [`Export-root/Work ${workId}/Week 1 ${week1Id}.html`]: `<article><header><h1 class="page-title">Week 1</h1></header><div class="page-body"><p>First week</p></div></article>`,
      [`Export-root/Work ${workId}/Week 2 ${week2Id}.html`]: `<article><header><h1 class="page-title">Week 2</h1></header><div class="page-body"><p>Back to <a href="https://www.notion.so/Week-1-${week1Id}">Previous week</a></p><ul class="toggle"><li><details><summary>Toggle</summary><p>Inside</p></details></li></ul><figure class="image"><img src="Week%202%20${week2Id}/shot.png" alt="Shot"/></figure><p><a href="Week%202%20${week2Id}/spec.pdf">Spec PDF</a></p></div></article>`,
      [`Export-root/Work ${workId}/Week 2 ${week2Id}/shot.png`]: SAMPLE_PNG,
      [`Export-root/Work ${workId}/Week 2 ${week2Id}/spec.pdf`]: SAMPLE_PDF,
      "__MACOSX/ignored.html": "ignored",
    });

    // Notion wraps inner zip inside an outer zip
    const outerZip = buildTestZip({
      "Export-part-1.zip": innerZip,
    });

    const fs = new MemoryFileSystem({ "Existing.md": "# Keep me\n" });
    const res = await importNotionZip({ fs, zipBytes: outerZip });

    expect(res.rootPath).toBe("Imported from Notion");
    expect(res.pagesImported).toBe(3);
    expect(res.imagesImported).toBe(1);
    expect(res.attachmentsImported).toBe(1);
    expect(res.warnings).toEqual([]);

    // Existing notes untouched
    expect(await fs.readText("Existing.md")).toBe("# Keep me\n");

    const store = new PageStore(fs);
    const tree = await store.listTree();
    expect(tree.map((n) => n.name)).toContain("Imported from Notion");

    const workMd = await store.read("Imported from Notion/Work");
    expect(workMd).toContain("[[Imported from Notion/Work/Week 2]]");

    const week2Md = await store.read("Imported from Notion/Work/Week 2");
    expect(week2Md).toContain("[[Imported from Notion/Work/Week 1|Previous week]]");
    expect(week2Md).toContain("<details>\n<summary>Toggle</summary>\n\nInside\n\n</details>");
    expect(week2Md).toContain("![Shot](Week%202/.assets/shot.png)");
    expect(week2Md).toContain("[Spec PDF](Week%202/.assets/spec.pdf)");
    expect(await fs.readBytes("Imported from Notion/Work/Week 2/.assets/shot.png")).toEqual(SAMPLE_PNG);
    expect(await fs.readBytes("Imported from Notion/Work/Week 2/.assets/spec.pdf")).toEqual(SAMPLE_PDF);

    // Second import does not overwrite the first
    const res2 = await importNotionZip({ fs, zipBytes: outerZip });
    expect(res2.rootPath).toBe("Imported from Notion (2)");
  });

  it("imports Markdown Notion exports, rewrites links/assets, and warns without aborting on oversized assets", async () => {
    const aId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const bId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    const hugeBytes = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    const mdZip = buildTestZip({
      [`Alpha ${aId}.md`]: `# Alpha\n\nSee [Beta](Beta%20${bId}.md) and ![ok](Alpha%20${aId}/pic.png) and ![huge](Alpha%20${aId}/huge.png).\n`,
      [`Alpha ${aId}/pic.png`]: SAMPLE_PNG,
      [`Alpha ${aId}/huge.png`]: hugeBytes,
      [`Beta ${bId}.md`]: "# Beta\n\n- [x] Done\n",
      "../escape.md": "should be rejected",
    });

    const fs = new MemoryFileSystem();
    const res = await importNotionZip({ fs, zipBytes: mdZip });

    expect(res.pagesImported).toBe(2);
    expect(res.imagesImported).toBe(1);
    expect(res.warnings.some((w) => w.reason === "too-large")).toBe(true);
    expect(res.warnings.some((w) => w.reason === "invalid-zip-entry")).toBe(true);

    const alpha = await fs.readText("Imported from Notion/Alpha.md");
    expect(alpha).toContain("[[Imported from Notion/Beta]]");
    expect(alpha).toContain("![ok](Alpha/.assets/pic.png)");
    expect(await fs.readBytes("Imported from Notion/Alpha/.assets/pic.png")).toEqual(SAMPLE_PNG);
    expect(await fs.exists("Imported from Notion/Alpha/.assets/huge.png")).toBeNull();
  });

  it("imports a realistic multi-level Notion Markdown & CSV workspace structure cleanly", async () => {
    const hubId = "10000000000000000000000000000001";
    const areaId = "10000000000000000000000000000002";
    const sprintId = "10000000000000000000000000000003";
    const specId = "10000000000000000000000000000004";
    const uniId = "10000000000000000000000000000005";
    const dupAId = "10000000000000000000000000000006";
    const dupBId = "10000000000000000000000000000007";
    const csvId = "10000000000000000000000000000008";

    const wrap = "Export-00000000/Private & Shared";
    const zip = buildTestZip({
      // Folder-only section ("Projects") + ID-less child folders matching ID'd .md pages
      [`${wrap}/Projects/Project Atlas ${hubId}.md`]: [
        "# Project Atlas",
        "",
        "- [x] Top task",
        "- [ ] Parent task",
        "  - [ ] Nested task",
        "",
        `![Diagram](Project%20Atlas/diagram.png)`,
        `[Milestones](Project%20Atlas/Milestones%20${csvId}.csv)`,
        `[Unicode Note](../Knowledge/K%E1%BA%BF%20ho%E1%BA%A1ch%20${uniId}.md)`,
        `[Deep Spec](https://www.notion.so/workspace/${specId})`,
        `[Unexported](https://www.notion.so/workspace/ffffffffffffffffffffffffffffffff)`,
      ].join("\n"),
      [`${wrap}/Projects/Project Atlas/diagram.png`]: SAMPLE_PNG,
      [`${wrap}/Projects/Project Atlas/Milestones ${csvId}.csv`]: "Task,Done\nA,Yes\n",
      [`${wrap}/Projects/Project Atlas/Area Alpha ${areaId}.md`]: "# Area Alpha\n",
      [`${wrap}/Projects/Project Atlas/Area Alpha/Sprint 1 ${sprintId}.md`]: "# Sprint 1\n",
      [`${wrap}/Projects/Project Atlas/Area Alpha/Sprint 1/Deep Spec ${specId}.md`]:
        "# Deep Spec\n\n| Col | Val |\n| --- | --- |\n| A | 1 |\n",
      // Non-ASCII page name + duplicate sibling page names
      [`${wrap}/Knowledge/Kế hoạch ${uniId}.md`]: "# Kế hoạch\n\n- [ ] Mục 1\n",
      [`${wrap}/Knowledge/Weekly Review ${dupAId}.md`]: "# Weekly Review\n\nFirst copy.\n",
      [`${wrap}/Knowledge/Weekly Review ${dupBId}.md`]: "# Weekly Review\n\nSecond copy.\n",
    });

    const fs = new MemoryFileSystem();
    const res = await importNotionZip({ fs, zipBytes: zip });

    expect(res.pagesImported).toBe(7);
    expect(res.imagesImported).toBe(1);
    expect(res.attachmentsImported).toBe(1);
    expect(res.warnings).toEqual([]);

    // Tree has zero folder-only gaps (intermediate "Projects" and "Knowledge" got empty .md files)
    const store = new PageStore(fs);
    const tree = await store.listTree();
    let folderOnlyCount = 0;
    const visit = (nodes: typeof tree) => {
      for (const n of nodes) {
        if (!n.hasFile) folderOnlyCount++;
        visit(n.children);
      }
    };
    visit(tree);
    expect(folderOnlyCount).toBe(0);

    // Deep nesting matched ID-less folders to their parent pages
    expect(
      await fs.exists(
        "Imported from Notion/Projects/Project Atlas/Area Alpha/Sprint 1/Deep Spec.md",
      ),
    ).toBe("file");

    // Duplicate sibling titles deduplicated cleanly
    expect(await fs.exists("Imported from Notion/Knowledge/Weekly Review.md")).toBe("file");
    expect(await fs.exists("Imported from Notion/Knowledge/Weekly Review (2).md")).toBe("file");

    // Links, Notion URLs, image, and CSV attachment all rewritten properly
    const hubMd = await fs.readText("Imported from Notion/Projects/Project Atlas.md");
    expect(hubMd).toContain("![Diagram](Project%20Atlas/.assets/diagram.png)");
    expect(hubMd).toContain(
      `[Milestones](Project%20Atlas/.assets/Milestones%20${csvId}.csv)`,
    );
    expect(hubMd).toContain("[[Imported from Notion/Knowledge/Kế hoạch|Unicode Note]]");
    expect(hubMd).toContain(
      "[[Imported from Notion/Projects/Project Atlas/Area Alpha/Sprint 1/Deep Spec]]",
    );
    expect(hubMd).toContain(
      "[Unexported](https://www.notion.so/workspace/ffffffffffffffffffffffffffffffff)",
    );
  });
});
