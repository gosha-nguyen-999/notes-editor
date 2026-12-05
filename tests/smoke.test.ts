import { describe, expect, it } from "vitest";
import { APP_NAME } from "../src/core/app";

describe("smoke", () => {
  it("has the app name", () => {
    expect(APP_NAME).toBe("Notes Editor");
  });
});
