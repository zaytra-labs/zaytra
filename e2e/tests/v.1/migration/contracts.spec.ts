import { execFileSync } from "node:child_process";
import { test } from "../../../fixtures/api.js";

test("declarations, broker manifest, supergraph and SQL schema match the baseline", async () => {
  const update = process.env.E2E_UPDATE_CONTRACTS === "1" ? ["--update"] : [];
  for (const args of [
    ["--import", "tsx", "--conditions=zaytra-source", "e2e/scripts/contracts.ts", ...update],
    ["e2e/scripts/supergraph.mjs", ...update],
    ["e2e/scripts/live-contracts.mjs", ...update],
  ]) {
    execFileSync(process.execPath, args, { stdio: "pipe", timeout: 20000 });
  }
});
