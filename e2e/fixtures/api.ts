import { readFileSync } from "node:fs";
import { test as base, expect } from "@playwright/test";

export const test = base.extend<{
  endpoints: {
    gateway: string;
    iam: string;
    proxy: string;
    conductorToken: string;
    resolverToken: string;
    databases: { portal: string; zaytra_dbos: string };
  };
}>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructuring fixtures.
  endpoints: async ({}, use) => {
    if (!process.env.E2E_ENDPOINTS) {
      throw new Error("Run e2e/scripts/run.mjs with a topology");
    }
    await use(JSON.parse(readFileSync(process.env.E2E_ENDPOINTS, "utf8")));
  },
});
export { expect };
