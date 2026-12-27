import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const WRANGLER_PATH = path.join(ROOT, "wrangler.jsonc");
const TEMP_DIR = path.join(ROOT, ".wrangler");
const TEMP_CONFIG_REL = ".wrangler/deploy-config.json";
const TEMP_CONFIG_PATH = path.join(TEMP_DIR, "deploy-config.json");
const KV_ID_RE = /^[a-f0-9]{32}$/i;

function stripJsonComments(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < raw.length && raw[i] !== "\n") {
        i++;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) {
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

const extraArgs = process.argv.slice(2);
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const kvId = process.env.PUBLIC_SHARES_KV_ID?.trim() ?? "";

if (kvId.length === 0) {
  const res = spawnSync(npxCmd, ["wrangler", "deploy", ...extraArgs], {
    cwd: ROOT,
    stdio: "inherit",
  });
  process.exit(res.status ?? 1);
}

if (!KV_ID_RE.test(kvId)) {
  console.error(
    "Error: PUBLIC_SHARES_KV_ID must be a 32-character hexadecimal Cloudflare Workers KV namespace ID.",
  );
  process.exit(1);
}

const rawConfig = fs.readFileSync(WRANGLER_PATH, "utf-8");
const baseConfig = JSON.parse(stripJsonComments(rawConfig));

const deployConfig = {
  ...baseConfig,
  main: "../src/share/worker.ts",
  assets: {
    ...(baseConfig.assets ?? {}),
    directory: "../dist",
  },
  kv_namespaces: [
    {
      binding: "PUBLIC_SHARES",
      id: kvId,
    },
  ],
};

fs.mkdirSync(TEMP_DIR, { recursive: true });
fs.writeFileSync(
  TEMP_CONFIG_PATH,
  `${JSON.stringify(deployConfig, null, 2)}\n`,
  "utf-8",
);

let exitCode = 1;
try {
  const res = spawnSync(
    npxCmd,
    ["wrangler", "deploy", "--config", TEMP_CONFIG_REL, ...extraArgs],
    {
      cwd: ROOT,
      stdio: "inherit",
    },
  );
  exitCode = res.status ?? 1;
} finally {
  try {
    fs.unlinkSync(TEMP_CONFIG_PATH);
  } catch {
    // Ignore cleanup errors if temp file was already removed
  }
}

process.exit(exitCode);
