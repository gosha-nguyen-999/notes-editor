import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["spike/**", "node_modules/**", "dist/**", "src-tauri/**"],
  },
});
