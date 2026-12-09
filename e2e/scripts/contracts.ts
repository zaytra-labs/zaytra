import "reflect-metadata";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getConfig, setServiceDeclarations } from "@zaytra/service-config";
import { loadServiceDeclarations } from "../../services/bootstrap/src/service-registry.js";

export function stable(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stable);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, item]) => [key, stable(item)]),
    );
  }
  return value;
}

export async function snapshot(name: string, value: unknown) {
  const path = resolve("e2e/snapshots", name);
  const actual = typeof value === "string" ? value : JSON.stringify(stable(value), null, 2) + "\n";
  if (process.argv.includes("--update")) {
    await mkdir(resolve("e2e/snapshots"), { recursive: true });
    await writeFile(path, actual);
    console.log(`Updated ${name}`);
  } else {
    assert.equal(actual, await readFile(path, "utf8"), `Contract changed: ${name}`);
    console.log(`Matched ${name}`);
  }
}

const config = getConfig();
const declarations = await loadServiceDeclarations(Object.keys(config.services).sort());
setServiceDeclarations(declarations);
await snapshot(
  "declarations.json",
  declarations.filter(({ service }) => service !== "test"),
);
