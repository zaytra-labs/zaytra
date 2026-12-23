import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
    reporters: ["default", resolve(import.meta.dirname, "../../scripts/test-results/vitest.mjs")],
  },
});
