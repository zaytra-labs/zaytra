import { execFileSync } from "node:child_process";
import { zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx21",
    aspect: "happy-path",
    title: "declarations, broker manifest, supergraph and SQL schema match the baseline",
  },
  async () => {
    const update = process.env.E2E_UPDATE_CONTRACTS === "1" ? ["--update"] : [];
    for (const args of [
      ["--import", "tsx", "--conditions=zaytra-source", "e2e/scripts/contracts.ts", ...update],
      ["e2e/scripts/supergraph.mjs", ...update],
      ["e2e/scripts/live-contracts.mjs", ...update],
    ]) {
      execFileSync(process.execPath, args, { stdio: "pipe", timeout: 20000 });
    }
  },
);
