import { describe, expect, it } from "vitest";
import {
  conflictCopyPath,
  conflictStamp,
  parseConflicts,
  resolveConflict,
  serializeConflicts,
  updateConflicts,
  type StoredConflict,
} from "../src/core/conflicts";

const at = new Date(2026, 11, 6, 9, 5); // 6 Dec 2026, 09:05 local time
const sha = (c: string) => c.repeat(40);
const conflict: StoredConflict = {
  path: "Work/Plan.md",
  kind: "merge",
  remoteSha: sha("a"),
  remoteText: "their text",
  detectedAt: "2026-12-06T08:00:00.000Z",
};

describe("conflictCopyPath", () => {
  it("names the other copy '<Title> (conflict YYYY-MM-DD HHMM)' under the same parent", () => {
    expect(conflictStamp(at)).toBe("2026-12-06 0905");
    expect(conflictCopyPath("Work/Plan.md", at, [])).toBe("Work/Plan (conflict 2026-12-06 0905).md");
    expect(conflictCopyPath("Plan.md", at, [])).toBe("Plan (conflict 2026-12-06 0905).md");
  });

  it("adds a number when that name is taken, ignoring capitals", () => {
    const taken = ["Work/plan (CONFLICT 2026-12-06 0905).md", "Work/Plan (conflict 2026-12-06 0905) (2).md"];
    expect(conflictCopyPath("Work/Plan.md", at, taken)).toBe("Work/Plan (conflict 2026-12-06 0905) (3).md");
  });
});

describe("resolveConflict", () => {
  it("keep mine: changes no file and records GitHub's version as the base, so the next sync sends mine", () => {
    expect(resolveConflict(conflict, "mine", at, [])).toEqual({
      writes: [],
      base: { path: "Work/Plan.md", sha: sha("a"), text: "their text" },
    });
  });

  it("take theirs: writes GitHub's text over the page", () => {
    expect(resolveConflict(conflict, "theirs", at, [])).toEqual({
      writes: [{ path: "Work/Plan.md", text: "their text" }],
      base: { path: "Work/Plan.md", sha: sha("a"), text: "their text" },
    });
  });

  it("keep both: keeps mine in place and saves theirs as a conflict copy beside it", () => {
    expect(resolveConflict(conflict, "both", at, ["Work/Plan.md"])).toEqual({
      writes: [{ path: "Work/Plan (conflict 2026-12-06 0905).md", text: "their text" }],
      base: { path: "Work/Plan.md", sha: sha("a"), text: "their text" },
    });
  });
});

describe("updateConflicts", () => {
  it("keeps the latest sync's list, sorted, remembering when each was first seen", () => {
    const fromSync = [
      { path: "Work/Plan.md", kind: "merge" as const, remoteSha: sha("b"), remoteText: "newer" },
      { path: "A.md", kind: "add-add" as const, remoteSha: sha("c"), remoteText: "x" },
    ];
    expect(updateConflicts([conflict, { ...conflict, path: "Gone.md" }], fromSync, at)).toEqual([
      { path: "A.md", kind: "add-add", remoteSha: sha("c"), remoteText: "x", detectedAt: at.toISOString() },
      { path: "Work/Plan.md", kind: "merge", remoteSha: sha("b"), remoteText: "newer", detectedAt: "2026-12-06T08:00:00.000Z" },
    ]);
  });
});

describe("conflicts file", () => {
  it("reads back what it writes", () => {
    expect(parseConflicts(serializeConflicts([conflict]))).toEqual([conflict]);
  });

  it("gives an empty list for a missing or broken file, and drops bad entries", () => {
    expect(parseConflicts(null)).toEqual([]);
    expect(parseConflicts("{")).toEqual([]);
    expect(parseConflicts(JSON.stringify([conflict, { ...conflict, remoteSha: "x" }, { path: 1 }]))).toEqual([conflict]);
  });
});
