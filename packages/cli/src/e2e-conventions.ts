/** Shared by Playwright discovery and the canonical scenario link check. */
export const UNIT_TEST_MATCH = [
  "{services,apps,packages,infra,admin}/**/*.{spec,test}.{ts,tsx}",
  "scripts/**/*.test.mjs",
];
export const E2E_DIR = "e2e";
export const E2E_TEST_MATCH = "**/*.spec.ts";
export const E2E_IGNORE = ["**/e2e/archive/**", "**/dist/**", "**/node_modules/**"];
