import { describe, expect, it } from "vitest";
import {
  defaultDeviceName,
  interpretRepoResponse,
  isValidBranch,
  parseAccount,
  parseRepoInput,
  serializeAccount,
  tokenCreationUrl,
  tokenKind,
  type Account,
} from "../src/core/account";

describe("parseRepoInput", () => {
  it("accepts owner/repo and the usual GitHub URLs", () => {
    const ref = { owner: "alice", repo: "my-notes" };
    expect(parseRepoInput("alice/my-notes")).toEqual(ref);
    expect(parseRepoInput("  https://github.com/alice/my-notes  ")).toEqual(ref);
    expect(parseRepoInput("https://github.com/alice/my-notes.git")).toEqual(ref);
    expect(parseRepoInput("github.com/alice/my-notes/")).toEqual(ref);
    expect(parseRepoInput("https://www.github.com/alice/my-notes?tab=readme")).toEqual(ref);
    expect(parseRepoInput("git@github.com:alice/my-notes.git")).toEqual(ref);
    expect(parseRepoInput("a-b/notes.v2_x")).toEqual({ owner: "a-b", repo: "notes.v2_x" });
  });

  it("rejects anything else", () => {
    for (const bad of [
      "",
      "my-notes",
      "alice/my-notes/tree/main",
      "https://gitlab.com/alice/notes",
      "-alice/notes",
      "ali--ce/notes",
      "alice/no tes",
      "alice/..",
      "a".repeat(40) + "/notes",
    ]) {
      expect(parseRepoInput(bad)).toBe(null);
    }
  });
});

describe("tokenKind", () => {
  it("recognises fine-grained tokens, and classic ones (which are refused as too broad)", () => {
    expect(tokenKind("github_pat_" + "A1_b".repeat(20) + "xy")).toBe("fine-grained");
    expect(tokenKind("  github_pat_" + "a".repeat(82) + "\n")).toBe("fine-grained");
    expect(tokenKind("ghp_" + "a".repeat(36))).toBe("classic");
    expect(tokenKind("gho_" + "B".repeat(36))).toBe("classic");
    expect(tokenKind("github_pat_short")).toBe("invalid");
    expect(tokenKind("hello")).toBe("invalid");
    expect(tokenKind("")).toBe("invalid");
  });
});

describe("tokenCreationUrl", () => {
  it("opens GitHub's new fine-grained token page, pre-filled", () => {
    const url = new URL(tokenCreationUrl({ owner: "alice", repo: "my-notes" }, "Office PC"));
    expect(url.origin + url.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(url.searchParams.get("name")).toBe("Notes Editor – Office PC");
    expect(url.searchParams.get("target_name")).toBe("alice");
    expect(url.searchParams.get("contents")).toBe("write");
    expect(url.searchParams.get("expires_in")).toBe("366");
    expect(url.searchParams.get("description")).toContain("alice/my-notes");
  });

  it("keeps the token name within GitHub's 40 characters", () => {
    const url = new URL(tokenCreationUrl({ owner: "o", repo: "r" }, "x".repeat(60)));
    expect(url.searchParams.get("name")!.length).toBeLessThanOrEqual(40);
  });
});

describe("interpretRepoResponse", () => {
  const ok = (body: object) => interpretRepoResponse({ status: 200, body });

  it("accepts a token that can write, giving the default branch and whether the repo is empty", () => {
    expect(ok({ default_branch: "main", permissions: { push: true }, size: 12 })).toEqual({
      ok: true,
      defaultBranch: "main",
      isEmpty: false,
    });
    expect(ok({ default_branch: "trunk", permissions: { push: true }, size: 0 })).toEqual({
      ok: true,
      defaultBranch: "trunk",
      isEmpty: true,
    });
    expect(ok({ permissions: { push: true } })).toMatchObject({ ok: true, defaultBranch: "main" });
  });

  it("explains each kind of failure", () => {
    expect(ok({ default_branch: "main", permissions: { push: false } })).toMatchObject({ ok: false, reason: "read-only" });
    expect(interpretRepoResponse({ status: 401 })).toMatchObject({ ok: false, reason: "bad-token" });
    expect(interpretRepoResponse({ status: 404 })).toMatchObject({ ok: false, reason: "not-found" });
    expect(interpretRepoResponse({ status: 403, rateLimitRemaining: 5 })).toMatchObject({ ok: false, reason: "not-found" });
    expect(interpretRepoResponse({ status: 403, rateLimitRemaining: 0 })).toMatchObject({ ok: false, reason: "rate-limited" });
    expect(interpretRepoResponse({ status: 500 })).toMatchObject({ ok: false, reason: "error" });
    expect(interpretRepoResponse(null)).toMatchObject({ ok: false, reason: "offline" });
  });

  it("gives a message in words for every failure", () => {
    for (const r of [{ status: 401 }, { status: 404 }, { status: 500 }, null]) {
      const res = interpretRepoResponse(r);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.message.length).toBeGreaterThan(10);
    }
  });
});

describe("isValidBranch", () => {
  it("follows git's branch name rules", () => {
    for (const good of ["main", "notes/phone", "v1.2", "Hòa"]) expect(isValidBranch(good)).toBe(true);
    for (const bad of ["", "a b", "a..b", "/a", "a/", "a//b", "a.lock", "a~1", "a^", "a:b", "a?", "a*", "a[", "a\\b", "@", "a@{1}"]) {
      expect(isValidBranch(bad)).toBe(false);
    }
  });
});

describe("account file", () => {
  const github: Account = { version: 1, mode: "github", deviceName: "Office PC", owner: "alice", repo: "my-notes", branch: "main" };
  const device: Account = { version: 1, mode: "device", deviceName: "Phone" };

  it("reads back what it writes", () => {
    expect(parseAccount(serializeAccount(github))).toEqual(github);
    expect(parseAccount(serializeAccount(device))).toEqual(device);
    expect(serializeAccount(device).endsWith("\n")).toBe(true);
  });

  it("never holds the token", () => {
    expect(serializeAccount(github)).not.toMatch(/token|github_pat_/i);
  });

  it("gives null for a missing, broken or invalid file, so the welcome screen shows", () => {
    expect(parseAccount(null)).toBe(null);
    expect(parseAccount("{")).toBe(null);
    expect(parseAccount(JSON.stringify({ ...github, version: 2 }))).toBe(null);
    expect(parseAccount(JSON.stringify({ ...github, repo: "bad repo" }))).toBe(null);
    expect(parseAccount(JSON.stringify({ ...github, branch: "a..b" }))).toBe(null);
    expect(parseAccount(JSON.stringify({ ...device, deviceName: " " }))).toBe(null);
    expect(parseAccount(JSON.stringify({ ...device, mode: "google" }))).toBe(null);
  });

  it("drops unknown fields", () => {
    expect(parseAccount(JSON.stringify({ ...device, extra: 1 }))).toEqual(device);
  });
});

describe("defaultDeviceName", () => {
  it("uses the computer's name, or a plain fallback", () => {
    expect(defaultDeviceName("windows", "DESKTOP-42")).toBe("DESKTOP-42");
    expect(defaultDeviceName("windows", "  ")).toBe("Windows PC");
    expect(defaultDeviceName("android", null)).toBe("Android phone");
    expect(defaultDeviceName("windows", "x".repeat(60))).toHaveLength(40);
  });
});
