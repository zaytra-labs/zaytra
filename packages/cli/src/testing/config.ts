import { matchesGlob } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { TestingConfigSchema, type TestingConfig, type TestingIgnoreEntry } from "./types.js";

export const TESTING_CONFIG_FILE = "zaytra.testing.yml";

export function loadTestingConfig(
  rootDir: string,
  configFile = TESTING_CONFIG_FILE,
): TestingConfig {
  const path = join(rootDir, configFile);
  if (!existsSync(path)) {
    return {};
  }
  const raw = readFileSync(path, "utf8");
  const parsed = parseYaml(raw);
  if (parsed === null || parsed === undefined) {
    return {};
  }
  const result = TestingConfigSchema.safeParse(parsed);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid ${configFile}: ${details}`);
  }
  return result.data;
}

/** Matches an operation ID, scenario ID, or path against configured ignore entries. */
export function matchIgnoreReason(
  candidates: readonly string[],
  entries: readonly TestingIgnoreEntry[] | undefined,
): string | undefined {
  if (!entries || entries.length === 0) {
    return undefined;
  }
  for (const entry of entries) {
    const target = entry.target.trim();
    for (const candidate of candidates) {
      if (candidate === target) {
        return entry.reason;
      }
      if (target.includes("*") && matchesGlob(candidate, target)) {
        return entry.reason;
      }
    }
  }
  return undefined;
}
