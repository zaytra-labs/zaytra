import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { resolveCliEntry } from "../src/bin/cli-entry.js";

let rootDir: string;

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function installCli(nodeModules: string, version: string): string {
  const dir = join(nodeModules, "@zaytra", "cli");
  writeJson(join(dir, "package.json"), {
    name: "@zaytra/cli",
    version,
    bin: { zaytra: "./dist/cli.js" },
  });
  return join(dir, "dist", "cli.js");
}

/** The bundled `zaytra` bin inside an installed `zaytra` package. */
function zaytraBin(nodeModules: string): URL {
  const bin = join(nodeModules, "zaytra", "dist", "bin", "zaytra.js");
  writeJson(join(nodeModules, "zaytra", "package.json"), { name: "zaytra", version: "1.0.0" });
  return pathToFileURL(bin);
}

beforeEach(() => {
  rootDir = realpathSync(mkdtempSync(join(tmpdir(), "zaytra-cli-entry-")));
});

afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe("resolveCliEntry", () => {
  it("SC-pj8j: runs the CLI of the project in the working directory", () => {
    const project = join(rootDir, "project");
    const nodeModules = join(project, "node_modules");
    const projectCli = installCli(nodeModules, "1.1.0");
    // A nested copy that the package manager installed for the `zaytra` dependency.
    installCli(join(nodeModules, "zaytra", "node_modules"), "1.0.0");
    const bin = zaytraBin(nodeModules);
    mkdirSync(join(project, "services", "billing"), { recursive: true });

    const entry = resolveCliEntry(join(project, "services", "billing"), bin);

    assert.equal(entry.href, pathToFileURL(projectCli).href);
  });

  it("falls back to the CLI dependency of the zaytra package outside a project", () => {
    const cache = join(rootDir, "npx", "node_modules");
    const cli = installCli(cache, "1.0.0");
    const bin = zaytraBin(cache);
    const outside = join(rootDir, "empty");
    mkdirSync(outside);

    assert.equal(resolveCliEntry(outside, bin).href, pathToFileURL(cli).href);
  });

  it("fails when @zaytra/cli has no zaytra bin", () => {
    const cache = join(rootDir, "npx", "node_modules");
    writeJson(join(cache, "@zaytra", "cli", "package.json"), { name: "@zaytra/cli" });

    assert.throws(
      () => resolveCliEntry(join(rootDir, "npx"), zaytraBin(cache)),
      /@zaytra\/cli at .* has no "zaytra" bin/,
    );
  });
});
