import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/v.1",
  testMatch: "**/*.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: "list",
  outputDir: "../.zaytra/migration/results",
});
