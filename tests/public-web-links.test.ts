/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import {
  createPublicShare,
  deletePublicShare,
  emptyPublicShares,
  fetchPublicShare,
  forgetPublicSharesInside,
  getPublicShare,
  MAX_PUBLIC_SHARE_BYTES,
  parsePublicShares,
  prunePublicSharesToTree,
  PUBLIC_SHARES_PATH,
  PublicSharesStore,
  remapPublicSharesInside,
  renderPublicMarkdownHtml,
  serializePublicShares,
  setPublicShare,
  updatePublicShare,
} from "../src/core/public-shares";
import { isSyncedPath } from "../src/core/sync-plan";
import {
  buildPublicShareHash,
  buildPublicShareUrl,
  isValidShareId,
  parsePublicShareHash,
  PUBLIC_SHARE_HASH_PREFIX,
} from "../src/core/web-links";
import { MemoryFs } from "../src/core/memory-fs";
import type { TreeNode } from "../src/core/pages";
import { handleShareRequest, MemoryShareKvStore } from "../src/share/handler";
import shareFunctionSource from "../functions/api/share/[[id]].ts?raw";
import shareDialogSource from "../src/ui/ShareDialog.tsx?raw";
import publicNoteViewSource from "../src/ui/PublicNoteView.tsx?raw";
import appSource from "../src/ui/App.tsx?raw";
import webDeployDocSource from "../docs/WEB-DEPLOY.md?raw";

function makeKvFetch(kv: MemoryShareKvStore): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === "string"
        ? input.startsWith("http")
          ? input
          : `https://notes.example.com${input}`
        : input instanceof URL
          ? input.toString()
          : input.url;
    const req = new Request(urlStr, init);
    return handleShareRequest(req, kv);
  }) as typeof fetch;
}

describe("Public share URL helpers (src/core/web-links.ts)", () => {
  it("validates, builds, and parses public share hashes and URLs", () => {
    expect(PUBLIC_SHARE_HASH_PREFIX).toBe("#/p/");
    expect(isValidShareId("AbCd1234_-xyz987")).toBe(true);
    expect(isValidShareId("short")).toBe(false);
    expect(isValidShareId("has/slash123")).toBe(false);
    expect(isValidShareId("has..dots123")).toBe(false);

    expect(buildPublicShareHash("AbCd1234_-xyz987")).toBe(
      "#/p/AbCd1234_-xyz987",
    );
    expect(buildPublicShareHash("bad id")).toBe("");

    expect(parsePublicShareHash("#/p/AbCd1234_-xyz987")).toBe(
      "AbCd1234_-xyz987",
    );
    expect(parsePublicShareHash("/p/AbCd1234_-xyz987")).toBe(
      "AbCd1234_-xyz987",
    );
    expect(parsePublicShareHash("#/page/Welcome")).toBeNull();
    expect(parsePublicShareHash("#/p/short")).toBeNull();
    expect(parsePublicShareHash("#/p/a/b/c1234567")).toBeNull();

    expect(
      buildPublicShareUrl(
        "https://notes.example.com/#/page/Welcome",
        "AbCd1234_-xyz987",
      ),
    ).toBe("https://notes.example.com/#/p/AbCd1234_-xyz987");
  });
});

describe("Synced public shares metadata (src/core/public-shares.ts)", () => {
  it("uses a synced .notes-editor/*.json path and round-trips records", async () => {
    expect(PUBLIC_SHARES_PATH).toBe(".notes-editor/shares.json");
    expect(isSyncedPath(PUBLIC_SHARES_PATH)).toBe(true);

    const rec = {
      id: "AbCd1234efGh5678",
      editToken: "secret-edit-token-value",
      updatedAt: "2026-12-19T10:00:00.000Z",
    };
    let data = emptyPublicShares();
    data = setPublicShare(data, "Projects/Launch", rec);
    data = setPublicShare(data, "Welcome", {
      id: "ZzYy9988XxWw7766",
      editToken: "another-secret-token",
      updatedAt: "2026-12-19T11:00:00.000Z",
    });

    const parsed = parsePublicShares(serializePublicShares(data));
    expect(getPublicShare(parsed, "Projects/Launch")).toEqual(rec);
    expect(getPublicShare(parsed, "Missing")).toBeNull();

    const fs = new MemoryFs();
    const store = new PublicSharesStore(fs);
    await store.save(data);
    expect(await store.load()).toEqual(parsed);
  });

  it("remaps on rename/move, forgets on delete, and prunes to tree", () => {
    const recA = {
      id: "IdAlpha123456789",
      editToken: "tok-a",
      updatedAt: "2026-12-19T10:00:00.000Z",
    };
    const recB = {
      id: "IdBravo123456789",
      editToken: "tok-b",
      updatedAt: "2026-12-19T10:00:00.000Z",
    };

    let data = setPublicShare(emptyPublicShares(), "Work/Plan", recA);
    data = setPublicShare(data, "Personal/Notes", recB);

    const remapped = remapPublicSharesInside(data, "Work", "Archive/Work");
    expect(getPublicShare(remapped, "Work/Plan")).toBeNull();
    expect(getPublicShare(remapped, "Archive/Work/Plan")).toEqual(recA);
    expect(getPublicShare(remapped, "Personal/Notes")).toEqual(recB);

    const forgotten = forgetPublicSharesInside(remapped, "Archive");
    expect(getPublicShare(forgotten, "Archive/Work/Plan")).toBeNull();
    expect(getPublicShare(forgotten, "Personal/Notes")).toEqual(recB);

    const tree: TreeNode[] = [
      {
        name: "Personal",
        path: "Personal",
        hasFile: true,
        children: [
          {
            name: "Notes",
            path: "Personal/Notes",
            hasFile: true,
            children: [],
          },
        ],
      },
    ];
    const pruned = prunePublicSharesToTree(remapped, tree);
    expect(Object.keys(pruned.shares)).toEqual(["Personal/Notes"]);
  });
});

describe("Cloudflare share API handler + client helpers", () => {
  it("returns 503 when KV binding is missing", async () => {
    const res = await handleShareRequest(
      new Request("https://notes.example.com/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Test",
          icon: null,
          markdown: "# Hello\n",
        }),
      }),
      null,
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("PUBLIC_SHARES");
  });

  it("supports create, get, update, delete with hashed editToken and no hash leaks", async () => {
    const kv = new MemoryShareKvStore();
    const kvFetch = makeKvFetch(kv);

    // 1. Create
    const created = await createPublicShare(
      {
        title: "Launch Plan",
        icon: "🚀",
        markdown: "# Launch Plan\n\n- [x] Ready\n",
      },
      kvFetch,
    );
    expect(isValidShareId(created.id)).toBe(true);
    expect(created.editToken.length).toBeGreaterThanOrEqual(20);
    expect(created.updatedAt).toBeTruthy();

    // KV must NOT store plaintext editToken
    const rawStored = await kv.get(`share:${created.id}`);
    expect(rawStored).toBeTruthy();
    expect(rawStored).not.toContain(created.editToken);

    // 2. Get (public, no auth required, never exposes editTokenHash)
    const rawGet = await handleShareRequest(
      new Request(`https://notes.example.com/api/share/${created.id}`, {
        method: "GET",
      }),
      kv,
    );
    expect(rawGet.status).toBe(200);
    const getBodyText = await rawGet.text();
    expect(getBodyText).not.toContain("editToken");

    const fetched = await fetchPublicShare({ id: created.id }, kvFetch);
    expect(fetched).toEqual({
      id: created.id,
      title: "Launch Plan",
      icon: "🚀",
      markdown: "# Launch Plan\n\n- [x] Ready\n",
      updatedAt: created.updatedAt,
    });

    // 3. Unauthorized PUT/DELETE rejected (401 missing, 403 wrong token)
    const missingAuthPut = await handleShareRequest(
      new Request(`https://notes.example.com/api/share/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Hijack",
          icon: null,
          markdown: "nope",
        }),
      }),
      kv,
    );
    expect(missingAuthPut.status).toBe(401);

    const badAuthPut = await handleShareRequest(
      new Request(`https://notes.example.com/api/share/${created.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong-token-1234567890",
        },
        body: JSON.stringify({
          title: "Hijack",
          icon: null,
          markdown: "nope",
        }),
      }),
      kv,
    );
    expect(badAuthPut.status).toBe(403);

    const badAuthDelete = await handleShareRequest(
      new Request(`https://notes.example.com/api/share/${created.id}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer wrong-token-1234567890" },
      }),
      kv,
    );
    expect(badAuthDelete.status).toBe(403);

    // 4. Valid update
    const updated = await updatePublicShare(
      {
        id: created.id,
        editToken: created.editToken,
        title: "Launch Plan v2",
        icon: "✨",
        markdown: "# Launch Plan v2\n\nUpdated.\n",
      },
      kvFetch,
    );
    expect(updated.updatedAt).toBeTruthy();

    const fetchedAfterUpdate = await fetchPublicShare(
      { id: created.id },
      kvFetch,
    );
    expect(fetchedAfterUpdate?.title).toBe("Launch Plan v2");
    expect(fetchedAfterUpdate?.icon).toBe("✨");
    expect(fetchedAfterUpdate?.markdown).toContain("Updated.");

    // 5. Valid delete -> subsequent GET returns null (404)
    await deletePublicShare(
      { id: created.id, editToken: created.editToken },
      kvFetch,
    );
    const fetchedAfterDelete = await fetchPublicShare(
      { id: created.id },
      kvFetch,
    );
    expect(fetchedAfterDelete).toBeNull();
  });

  it("rejects oversized markdown snapshots with 413", async () => {
    const kv = new MemoryShareKvStore();
    const huge = "a".repeat(MAX_PUBLIC_SHARE_BYTES + 1024);
    const res = await handleShareRequest(
      new Request("https://notes.example.com/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Too big", icon: null, markdown: huge }),
      }),
      kv,
    );
    expect(res.status).toBe(413);
  });
});

describe("Safe public Markdown HTML renderer", () => {
  it("renders headings, tables, toggles, checkboxes, and strips private page link paths", () => {
    const md = [
      "# Shared Note",
      "",
      "- [x] Done task",
      "- See [[PrivateFolder/SecretSubpage|Public Label]]",
      "",
      "| Col A | Col B |",
      "| --- | --- |",
      "| Value 1 | Value 2 |",
      "",
      "<details>",
      "<summary>More info</summary>",
      "",
      "Hidden details text",
      "",
      "</details>",
    ].join("\n");

    const html = renderPublicMarkdownHtml(md);
    expect(html).toContain("<h1");
    expect(html).toContain("Shared Note");
    expect(html).toContain("<table");
    expect(html).toContain("Col A");
    expect(html).toContain("Value 1");
    expect(html).toContain("Public Label");
    expect(html).not.toContain("PrivateFolder/SecretSubpage");
    expect(html).toContain("More info");
    expect(html).toContain("Hidden details text");
  });

  it("neutralizes raw HTML scripts, event handlers, and javascript: links", () => {
    const hostile = [
      '<script>alert("xss")</script>',
      '<img src=x onerror="alert(1)">',
      "[Click me](javascript:alert(1))",
      "",
      "| Header |",
      "| --- |",
      '| <script>boom()</script> |',
    ].join("\n");

    const html = renderPublicMarkdownHtml(hostile);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/<img\b[^>]*onerror/i);
    expect(html).not.toMatch(/href\s*=\s*["']\s*javascript:/i);
  });
});

describe("Public links UI, Cloudflare Pages Function & docs wiring", () => {
  it("functions/api/share/[[id]].ts delegates to handleShareRequest with PUBLIC_SHARES", () => {
    expect(shareFunctionSource).toContain("handleShareRequest");
    expect(shareFunctionSource).toContain("PUBLIC_SHARES");
  });

  it("ShareDialog includes Personal link and Public link controls (Make public, Copy public link, Update, Turn off)", () => {
    expect(shareDialogSource).toContain("Personal link");
    expect(shareDialogSource).toContain("Public link");
    expect(shareDialogSource).toContain("Make public");
    expect(shareDialogSource).toContain("Copy public link");
    expect(shareDialogSource).toContain("Update");
    expect(shareDialogSource).toContain("Turn off");
  });

  it("PublicNoteView fetches and renders public snapshots read-only", () => {
    expect(publicNoteViewSource).toContain("fetchPublicShare");
    expect(publicNoteViewSource).toContain("renderPublicMarkdownHtml");
  });

  it("App wires PublicNoteView on #/p/... hash, ShareDialog, and PublicSharesStore", () => {
    expect(appSource).toContain("parsePublicShareHash");
    expect(appSource).toContain("PublicNoteView");
    expect(appSource).toContain("ShareDialog");
    expect(appSource).toContain("PublicSharesStore");
  });

  it("docs/WEB-DEPLOY.md documents Cloudflare KV PUBLIC_SHARES setup", () => {
    expect(webDeployDocSource).toContain("PUBLIC_SHARES");
    expect(webDeployDocSource).toContain("functions/api/share");
  });
});
