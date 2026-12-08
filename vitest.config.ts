import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for pure code (no database, no browser). Browser tests live in e2e/.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)) },
  },
  test: {
    include: ["apps/**/src/**/*.test.ts", "packages/**/src/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
  },
});
