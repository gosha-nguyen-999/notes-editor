/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { handleShareRequest, MemoryShareKvStore } from "../src/share/handler";
import workerDefault, { handleWorkerFetch } from "../src/share/worker";
import wranglerJsoncRaw from "../wrangler.jsonc?raw";
import deployWorkerScriptRaw from "../scripts/deploy-worker.mjs?raw";
import packageJsonRaw from "../package.json?raw";
import webDeployDocRaw from "../docs/WEB-DEPLOY.md?raw";

function stripJsonComments(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("Cloudflare Worker share routing (src/share/worker.ts)", () => {
  it("exports default fetch handler matching handleWorkerFetch", () => {
    expect(typeof workerDefault.fetch).toBe("function");
  });

  it("routes /api/share and /api/share/:id to handleShareRequest", async () => {
    const kv = new MemoryShareKvStore();
    const assetsCalled: string[] = [];
    const env = {
      PUBLIC_SHARES: kv,
      ASSETS: {
        async fetch(req: Request) {
          assetsCalled.push(new URL(req.url).pathname);
          return new Response("asset-ok", { status: 200 });
        },
      },
    };

    const createRes = await handleWorkerFetch(
      new Request("https://notes.example.workers.dev/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Worker Test",
          icon: "✨",
          markdown: "# Hello from Worker\n",
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const created = (await createRes.json()) as {
      id: string;
      editToken: string;
    };

    const getRes = await handleWorkerFetch(
      new Request(`https://notes.example.workers.dev/api/share/${created.id}`, {
        method: "GET",
      }),
      env,
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const snapshot = (await getRes.json()) as { title: string };
    expect(snapshot.title).toBe("Worker Test");
    expect(assetsCalled).toEqual([]);
  });

  it("forwards non-API routes to env.ASSETS and returns 404 when ASSETS is absent", async () => {
    const assetPaths: string[] = [];
    const res = await handleWorkerFetch(
      new Request("https://notes.example.workers.dev/assets/app.js"),
      {
        ASSETS: {
          async fetch(req: Request) {
            assetPaths.push(new URL(req.url).pathname);
            return new Response("console.log('ok')", { status: 200 });
          },
        },
      },
    );
    expect(res.status).toBe(200);
    expect(assetPaths).toEqual(["/assets/app.js"]);

    const noAssetsRes = await handleWorkerFetch(
      new Request("https://notes.example.workers.dev/"),
      {},
    );
    expect(noAssetsRes.status).toBe(404);
  });

  it("handles OPTIONS CORS preflight and includes CORS headers on 503", async () => {
    const preflight = await handleShareRequest(
      new Request("https://notes.example.workers.dev/api/share", {
        method: "OPTIONS",
      }),
      null,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toContain(
      "PUT",
    );
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain(
      "Authorization",
    );

    const missingKv = await handleWorkerFetch(
      new Request("https://notes.example.workers.dev/api/share/AbCd1234EfGh5678"),
      {},
    );
    expect(missingKv.status).toBe(503);
    expect(missingKv.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});

describe("wrangler.jsonc, deploy-worker script & docs", () => {
  it("declares valid Workers Static Assets config with /api/* worker routing and no hardcoded KV IDs", () => {
    const cfg = JSON.parse(stripJsonComments(wranglerJsoncRaw)) as {
      name?: string;
      main?: string;
      compatibility_date?: string;
      keep_vars?: boolean;
      kv_namespaces?: unknown;
      assets?: {
        directory?: string;
        binding?: string;
        not_found_handling?: string;
        run_worker_first?: string[];
      };
    };

    expect(cfg.name).toBe("notes-editor");
    expect(cfg.main).toBe("src/share/worker.ts");
    expect(cfg.compatibility_date).toBeTruthy();
    expect(cfg.assets?.directory).toBe("./dist");
    expect(cfg.assets?.binding).toBe("ASSETS");
    expect(cfg.assets?.not_found_handling).toBe("single-page-application");
    expect(cfg.assets?.run_worker_first).toContain("/api/*");
    expect(cfg.kv_namespaces).toBeUndefined();
  });

  it("wires deploy:worker script and PUBLIC_SHARES_KV_ID docs cleanly", () => {
    const pkg = JSON.parse(packageJsonRaw) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.["deploy:worker"]).toBe(
      "node scripts/deploy-worker.mjs",
    );

    expect(deployWorkerScriptRaw).toContain("PUBLIC_SHARES_KV_ID");
    expect(deployWorkerScriptRaw).toContain("PUBLIC_SHARES");
    expect(deployWorkerScriptRaw).toContain("wrangler");

    expect(webDeployDocRaw).toContain("PUBLIC_SHARES_KV_ID");
    expect(webDeployDocRaw).toContain("deploy:worker");
    expect(webDeployDocRaw).toContain("wrangler.jsonc");
  });
});
