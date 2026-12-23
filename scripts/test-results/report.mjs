// Test runners of the monorepo write their results here for coverage and spec statuses, in the
// format of `jest --json`. Without ZAYTRA_TEST_RESULTS nothing is written.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** @param {{ file: string, failed: boolean, tests: { title: string, status: string }[] }[]} files */
export function writeResults(files) {
  const directory = process.env.ZAYTRA_TEST_RESULTS;
  if (!directory || files.length === 0) {
    return;
  }
  mkdirSync(directory, { recursive: true });
  const testResults = files.map(({ file, failed, tests }) => ({
    name: relative(root, file).replaceAll("\\", "/"),
    status: failed ? "failed" : "passed",
    assertionResults: tests.map(({ title, status }) => ({ fullName: title, status })),
  }));
  writeFileSync(
    join(directory, `${randomUUID()}.json`),
    JSON.stringify({ revision: process.env.GITHUB_SHA, testResults }),
  );
}
