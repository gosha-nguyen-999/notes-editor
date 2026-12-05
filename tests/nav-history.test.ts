import { describe, expect, it } from "vitest";
import { MAX_HISTORY, NavHistory } from "../src/core/nav-history";

const visited = (...paths: string[]) => {
  const h = new NavHistory();
  for (const p of paths) h.visit(p);
  return h;
};

describe("NavHistory", () => {
  it("starts empty", () => {
    const h = new NavHistory();
    expect(h.current()).toBe(null);
    expect(h.canBack()).toBe(false);
    expect(h.canForward()).toBe(false);
    expect(h.back()).toBe(null);
    expect(h.forward()).toBe(null);
  });

  it("goes back and forward through visited pages", () => {
    const h = visited("A", "B", "C");
    expect(h.current()).toBe("C");
    expect(h.back()).toBe("B");
    expect(h.back()).toBe("A");
    expect(h.canBack()).toBe(false);
    expect(h.back()).toBe(null);
    expect(h.current()).toBe("A");
    expect(h.forward()).toBe("B");
    expect(h.forward()).toBe("C");
    expect(h.canForward()).toBe(false);
    expect(h.forward()).toBe(null);
  });

  it("drops the forward pages when a new page is visited after going back", () => {
    const h = visited("A", "B", "C");
    h.back();
    h.visit("D");
    expect(h.canForward()).toBe(false);
    expect(h.back()).toBe("B");
    expect(h.back()).toBe("A");
  });

  it("ignores visiting the page that is already current", () => {
    const h = visited("A", "A", "B", "B");
    expect(h.back()).toBe("A");
    expect(h.canBack()).toBe(false);
  });

  it("visiting the page you went back to keeps the forward pages", () => {
    const h = visited("A", "B");
    h.back();
    h.visit("A");
    expect(h.forward()).toBe("B");
  });

  it(`keeps at most ${MAX_HISTORY} entries, dropping the oldest`, () => {
    expect(MAX_HISTORY).toBe(100);
    const h = new NavHistory();
    for (let i = 0; i < 105; i++) h.visit(`P${i}`);
    let steps = 0;
    let last: string | null = null;
    for (let p = h.back(); p !== null; p = h.back()) {
      steps++;
      last = p;
    }
    expect(steps).toBe(99);
    expect(last).toBe("P5");
  });

  it("remap follows a rename or move, also for pages below it", () => {
    const h = visited("Work", "Work/Week 2", "Workshop", "home");
    h.remap("Work", "Job");
    expect(h.back()).toBe("Workshop");
    expect(h.back()).toBe("Job/Week 2");
    expect(h.back()).toBe("Job");
  });

  it("forget removes a trashed page and the pages below it, then joins equal neighbours", () => {
    const h = visited("A", "Work", "A", "Work/Week 2", "B");
    h.forget("Work");
    expect(h.current()).toBe("B");
    expect(h.back()).toBe("A");
    expect(h.canBack()).toBe(false);
  });

  it("forget of the current page makes the nearest earlier page current", () => {
    const h = visited("A", "B", "C");
    h.back(); // at B, C is forward
    h.forget("B");
    expect(h.current()).toBe("A");
    expect(h.forward()).toBe("C");
  });

  it("forget of every page empties it", () => {
    const h = visited("Work", "Work/A");
    h.forget("Work");
    expect(h.current()).toBe(null);
    expect(h.canBack()).toBe(false);
    expect(h.canForward()).toBe(false);
  });
});
