import { readFileSync } from "node:fs";
import { scanTestSource } from "../testing/test-scanner.js";

/** A declaration establishes a link. Coverage separately excludes empty bodies. */
export function collectTestLinks(path: string, ids: Set<string>): void {
  const source = readFileSync(path, "utf8");
  if (!source.includes("SC-")) {
    return;
  }
  for (const test of scanTestSource(source, path, path, "unit").tests) {
    for (const id of test.scenarios) {
      ids.add(id);
    }
  }
}
