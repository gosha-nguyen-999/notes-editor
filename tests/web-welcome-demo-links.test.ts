/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { parseAccount, serializeAccount, type Account } from "../src/core/account";
import {
  buildDemoDataset,
  DEMO_START_PAGE,
  seedDemoWorkspace,
} from "../src/core/demo-notes";
import { PageIconsStore } from "../src/core/page-icons";
import { PageStore } from "../src/core/pages";
import {
  buildPersonalPageHash,
  buildPersonalPageUrl,
  parsePersonalPageHash,
  PERSONAL_PAGE_HASH_PREFIX,
} from "../src/core/web-links";
import { MemoryKvStore, WebFileSystem } from "../src/platform/web-fs";
import welcomeScreenSource from "../src/ui/WelcomeScreen.tsx?raw";
import breadcrumbSource from "../src/ui/Breadcrumb.tsx?raw";
import rowMenuSource from "../src/ui/RowMenu.tsx?raw";
import appSource from "../src/ui/App.tsx?raw";
import readmeSource from "../README.md?raw";
import webDeployDocSource from "../docs/WEB-DEPLOY.md?raw";

describe("Account demo mode", () => {
  it("round-trips demo account with and without deviceId", () => {
    const basic: Account = {
      version: 1,
      mode: "demo",
      deviceName: "Web browser",
    };
    const parsedBasic = parseAccount(serializeAccount(basic));
    expect(parsedBasic).toEqual(basic);

    const withId: Account = {
      version: 1,
      mode: "demo",
      deviceName: "Web browser",
      deviceId: "abc123def456",
    };
    const parsedWithId = parseAccount(serializeAccount(withId));
    expect(parsedWithId).toEqual(withId);
  });

  it("rejects demo account with empty deviceName", () => {
    expect(
      parseAccount(
        JSON.stringify({ version: 1, mode: "demo", deviceName: "   " }),
      ),
    ).toBeNull();
  });

  it("keeps existing device, github, and google account parsing intact", () => {
    const device: Account = {
      version: 1,
      mode: "device",
      deviceName: "Windows PC",
    };
    const github: Account = {
      version: 1,
      mode: "github",
      deviceName: "Windows PC",
      owner: "octocat",
      repo: "my-notes",
      branch: "main",
    };
    const google: Account = {
      version: 1,
      mode: "google",
      deviceName: "Web browser",
      email: "user@example.com",
      rootFolderId: "folder-123",
      rootFolderName: "Notes Editor",
    };

    expect(parseAccount(serializeAccount(device))).toEqual(device);
    expect(parseAccount(serializeAccount(github))).toEqual(github);
    expect(parseAccount(serializeAccount(google))).toEqual(google);
  });
});

describe("Personal web links (src/core/web-links.ts)", () => {
  it("builds and parses simple, nested, spaced, punctuation, and Unicode paths", () => {
    expect(PERSONAL_PAGE_HASH_PREFIX).toBe("#/page/");

    const samples = [
      "Welcome",
      "Projects/Launch checklist",
      "Work/Week 2/Q&A Notes (Draft)",
      "Kế hoạch/Tuần 1/Ghi chú",
      "A/B/C/D",
    ];

    for (const sample of samples) {
      const hash = buildPersonalPageHash(sample);
      expect(hash.startsWith("#/page/")).toBe(true);
      expect(parsePersonalPageHash(hash)).toBe(sample);
      expect(parsePersonalPageHash(hash.slice(1))).toBe(sample);
    }

    expect(buildPersonalPageHash("Work/Week 2/Q&A")).toBe(
      "#/page/Work/Week%202/Q%26A",
    );
  });

  it("handles empty or slash-only inputs safely", () => {
    expect(buildPersonalPageHash("")).toBe("");
    expect(buildPersonalPageHash("   /  / ")).toBe("");
    expect(parsePersonalPageHash("")).toBeNull();
    expect(parsePersonalPageHash("#")).toBeNull();
    expect(parsePersonalPageHash("#/page/")).toBeNull();
    expect(parsePersonalPageHash("#/other/Welcome")).toBeNull();
    expect(parsePersonalPageHash("#/p/abc123")).toBeNull();
  });

  it("rejects malformed encodings, traversal segments, backslashes, and control characters", () => {
    expect(parsePersonalPageHash("#/page/%E0%A4%A")).toBeNull();
    expect(parsePersonalPageHash("#/page/..")).toBeNull();
    expect(parsePersonalPageHash("#/page/Work/../Secret")).toBeNull();
    expect(parsePersonalPageHash("#/page/./Welcome")).toBeNull();
    expect(parsePersonalPageHash("#/page/Work//Plan")).toBeNull();
    expect(parsePersonalPageHash("#/page/Work%5CPlan")).toBeNull();
    expect(parsePersonalPageHash("#/page/Work%00Plan")).toBeNull();
    expect(parsePersonalPageHash("#/page/Work%0APlan")).toBeNull();
  });

  it("builds full personal URLs replacing any existing hash", () => {
    expect(
      buildPersonalPageUrl(
        "https://notes.example.com/#/page/Old",
        "Projects/Launch checklist",
      ),
    ).toBe("https://notes.example.com/#/page/Projects/Launch%20checklist");

    expect(
      buildPersonalPageUrl("https://notes.example.com/app/", "Welcome"),
    ).toBe("https://notes.example.com/app/#/page/Welcome");

    expect(
      buildPersonalPageUrl("https://notes.example.com/#/page/Old", ""),
    ).toBe("https://notes.example.com/");
  });
});

describe("Curated web demo workspace (src/core/demo-notes.ts)", () => {
  it("provides a clean showcase dataset with start page, nested pages, table, toggle, page link, and icons", () => {
    const dataset = buildDemoDataset();
    expect(dataset.startPage).toBe(DEMO_START_PAGE);
    expect(DEMO_START_PAGE).toBe("Welcome");

    const filePaths = Object.keys(dataset.files);
    expect(filePaths.length).toBeGreaterThanOrEqual(4);
    expect(filePaths.length).toBeLessThanOrEqual(10);
    expect(dataset.files[`${DEMO_START_PAGE}.md`]).toBeTruthy();

    // Has nested pages
    expect(filePaths.some((p) => p.includes("/"))).toBe(true);

    // Showcases checkboxes, table, toggle, and [[Page link]] across the dataset
    const allText = Object.values(dataset.files).join("\n");
    expect(allText).toContain("- [");
    expect(allText).toContain("<details>");
    expect(allText).toMatch(/\|\s*---/);
    expect(allText).toContain("[[");

    // Has at least 2 preset icons including start page
    expect(Object.keys(dataset.icons).length).toBeGreaterThanOrEqual(2);
    expect(dataset.icons[DEMO_START_PAGE]).toBeTruthy();
  });

  it("seeds and cleanly resets a WebFileSystem workspace", async () => {
    const fs = new WebFileSystem(new MemoryKvStore());
    const seeded = await seedDemoWorkspace(fs);

    const store = new PageStore(fs);
    const tree = await store.listTree();
    expect(tree.some((n) => n.path === seeded.startPage)).toBe(true);
    expect(tree.some((n) => n.children.length > 0)).toBe(true);

    const iconsStore = new PageIconsStore(fs);
    const loadedIcons = await iconsStore.load();
    expect(loadedIcons.icons[seeded.startPage]).toBe(
      seeded.icons[seeded.startPage],
    );

    // User edits demo note, then resets demo
    await fs.writeText(`${seeded.startPage}.md`, "# Edited by visitor\n");
    await fs.clearAll();
    const reseeded = await seedDemoWorkspace(fs);
    const resetText = await fs.readText(`${reseeded.startPage}.md`);
    expect(resetText).toBe(reseeded.files[`${reseeded.startPage}.md`]);
  });
});

describe("Web Welcome, Demo banner, Copy web link & deploy docs wiring", () => {
  it("WelcomeScreen supports webMode (hides This device only) and Try demo", () => {
    expect(welcomeScreenSource).toContain("webMode");
    expect(welcomeScreenSource).toContain("onTryDemo");
    expect(welcomeScreenSource).toContain("Try demo");
    // "This device only" must be gated off when webMode is true
    expect(welcomeScreenSource).toMatch(
      /(?:!webMode|webMode\s*\?)[\s\S]*This device only/,
    );
  });

  it("Breadcrumb and RowMenu expose optional Copy web link action", () => {
    expect(breadcrumbSource).toContain("onCopyWebLink");
    expect(breadcrumbSource).toContain("Copy web link");
    expect(rowMenuSource).toContain("onCopyWebLink");
    expect(rowMenuSource).toContain("Copy web link");
  });

  it("App wires webMode Welcome, Demo banner, resetWebStorage sign-out, personal hash links, and hides Notes folder on web", () => {
    expect(appSource).toContain("seedDemoWorkspace");
    expect(appSource).toContain("buildPersonalPageHash");
    expect(appSource).toContain("parsePersonalPageHash");
    expect(appSource).toContain("buildPersonalPageUrl");
    expect(appSource).toContain("clearWebNotesStorage");
    expect(appSource).toContain("resetWebStorage");
    expect(appSource).toContain("Reset demo");
    expect(appSource).toContain("Connect my account");
    expect(appSource).toContain("hashchange");
    expect(appSource).toMatch(/platform === "desktop"\s*&&\s*!isWebRuntime\(\)/);
  });

  it("docs/WEB-DEPLOY.md and README.md document Cloudflare Pages deploy and web limits", () => {
    expect(webDeployDocSource).toContain("Cloudflare Pages");
    expect(webDeployDocSource).toContain("npm run build");
    expect(webDeployDocSource).toContain("dist");
    expect(webDeployDocSource).toContain("VITE_GOOGLE_WEB_CLIENT_ID");
    expect(webDeployDocSource.toLowerCase()).toContain("site data");

    expect(readmeSource).toContain("WEB-DEPLOY.md");
    expect(readmeSource.toLowerCase()).toContain("web");
  });
});
