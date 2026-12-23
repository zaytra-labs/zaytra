import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    reporters: ["default", resolve(import.meta.dirname, "../../scripts/test-results/vitest.mjs")],
    include: ["src/**/*.test.ts"],
    coverage: {
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
    },
    setupFiles: ["./src/__tests__/test/setup.ts"],
  },
});
