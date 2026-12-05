import { describe, expect, it } from "vitest";
import { appendCapture, captureLines, inboxPath } from "../src/core/capture";

describe("inboxPath", () => {
  it("puts Inbox.md in the capture folder, the top level by default", () => {
    expect(inboxPath("")).toBe("Inbox.md");
    expect(inboxPath("Work")).toBe("Work/Inbox.md");
    expect(inboxPath("/Work/Ideas/")).toBe("Work/Ideas/Inbox.md");
  });
});

describe("captureLines", () => {
  it("makes the text a list item", () => {
    expect(captureLines("call the bank")).toEqual(["- call the bank"]);
  });

  it("keeps a list marker or checkbox the user typed", () => {
    expect(captureLines("- [ ] buy milk")).toEqual(["- [ ] buy milk"]);
    expect(captureLines("1. first")).toEqual(["1. first"]);
    expect(captureLines("  - indented")).toEqual(["- indented"]);
  });

  it("indents the following lines under the item and keeps blank lines between them", () => {
    expect(captureLines("idea\r\nmore detail\n\n- sub point  ")).toEqual(["- idea", "  more detail", "", "  - sub point"]);
  });

  it("drops blank lines at the edges and gives null for nothing", () => {
    expect(captureLines("\n\n  note \n\n")).toEqual(["- note"]);
    expect(captureLines("   \n \n")).toBe(null);
    expect(captureLines("")).toBe(null);
  });
});

describe("appendCapture", () => {
  it("creates the Inbox page when it doesn't exist or is empty", () => {
    expect(appendCapture(null, "first")).toBe("# Inbox\n\n- first\n");
    expect(appendCapture("  \n", "first")).toBe("# Inbox\n\n- first\n");
  });

  it("adds to the end of an existing list without a blank line", () => {
    expect(appendCapture("# Inbox\n\n- one\n", "two")).toBe("# Inbox\n\n- one\n- two\n");
    expect(appendCapture("# Inbox\n\n- one\n  detail", "two")).toBe("# Inbox\n\n- one\n  detail\n- two\n");
  });

  it("leaves one blank line after other text, and never stacks blank lines", () => {
    expect(appendCapture("# Inbox", "two")).toBe("# Inbox\n\n- two\n");
    expect(appendCapture("Some text\n\n\n\n", "two")).toBe("Some text\n\n- two\n");
  });

  it("gives null for an empty capture, so nothing is written", () => {
    expect(appendCapture("# Inbox\n", "  ")).toBe(null);
  });
});
