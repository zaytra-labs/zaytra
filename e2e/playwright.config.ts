import { defineConfig } from "@playwright/test";
import { STAND_SUFFIX } from "./fixtures/stand.js";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: [["list"], ["./fixtures/coverage-reporter.ts"]],
  use: { trace: "retain-on-failure" },
  outputDir: `../.zaytra/migration/results${STAND_SUFFIX}`,
});
