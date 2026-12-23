import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resolveProjectRoot } from "./configLoader.js";
import {
  clearPlatformManifestCache,
  loadPlatformManifest,
  PLATFORM_MANIFEST_ENV,
  platformManifestPath,
} from "./platform-manifest.js";
import { clearUnitRegistryCache, getServiceAssetsDir } from "./unit-registry.js";

let workDir: string;
const savedEnv = { ...process.env };

beforeEach(() => {
  workDir = realpathSync(mkdtempSync(join(tmpdir(), "zaytra-service-config-")));
  delete process.env.CONFIG_FILE;
  delete process.env[PLATFORM_MANIFEST_ENV];
  clearPlatformManifestCache();
  clearUnitRegistryCache();
});

afterEach(() => {
  process.env = { ...savedEnv };
  clearPlatformManifestCache();
  clearUnitRegistryCache();
  rmSync(workDir, { recursive: true, force: true });
});

describe("resolveProjectRoot", () => {
  it("finds zaytra.yml upward from the starting directory", () => {
    writeFileSync(join(workDir, "zaytra.yml"), "global: {}\n");
    const nested = join(workDir, "src", "deep");
    mkdirSync(nested, { recursive: true });
    assert.equal(resolveProjectRoot(nested), workDir);
  });

  it("yields one root for an absolute and a relative CONFIG_FILE", () => {
    const configDir = join(workDir, "deploy", "runtime");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(workDir, "package.json"), "{}");
    writeFileSync(join(configDir, "config.yaml"), "global: {}\n");

    process.env.CONFIG_FILE = "deploy/runtime/config.yaml";
    assert.equal(resolveProjectRoot(join(workDir, "deploy")), workDir);
    process.env.CONFIG_FILE = join(configDir, "config.yaml");
    assert.equal(resolveProjectRoot(tmpdir()), workDir);
  });

  it("without package.json the root is the configuration file's directory", () => {
    const configDir = join(workDir, "deploy");
    mkdirSync(configDir);
    writeFileSync(join(configDir, "config.yaml"), "global: {}\n");
    process.env.CONFIG_FILE = join(configDir, "config.yaml");
    assert.equal(resolveProjectRoot(tmpdir()), configDir);
  });

  it("fails if there is no configuration", () => {
    process.env.CONFIG_FILE = "missing-zaytra.yml";
    assert.throws(() => resolveProjectRoot(workDir), /missing-zaytra\.yml not found/);
  });
});

describe("loadPlatformManifest", () => {
  function writeManifest(manifest: unknown): string {
    const manifestDir = join(workDir, "dist");
    mkdirSync(manifestDir, { recursive: true });
    const manifestPath = join(manifestDir, "platform.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(join(workDir, "zaytra.yml"), "global: {}\n");
    process.env.CONFIG_FILE = join(workDir, "zaytra.yml");
    process.env[PLATFORM_MANIFEST_ENV] = manifestPath;
    return manifestDir;
  }

  it("resolves unit paths relative to the manifest directory", () => {
    const dir = writeManifest({
      version: 1,
      graphql: "graphql",
      services: {
        audit: {
          entry: "services/audit/runtime.js",
          assets: "services/audit",
          migrations: { dir: "services/audit/migrations", schema: "audit", database: "service" },
          subgraph: { name: "audit", schema: "services/audit/schema/schema.graphql" },
        },
      },
      apps: { smtp: { entry: "apps/smtp/index.js", assets: "apps/smtp" } },
    });

    const manifest = loadPlatformManifest();
    const audit = manifest.services.get("audit")!;
    assert.equal(manifest.graphql, join(dir, "graphql"));
    assert.equal(audit.entry, join(dir, "services/audit/runtime.js"));
    assert.equal(audit.entryUrl, pathToFileURL(join(dir, "services/audit/runtime.js")).href);
    assert.equal(audit.migrations?.dir, join(dir, "services/audit/migrations"));
    assert.equal(audit.subgraph?.schema, join(dir, "services/audit/schema/schema.graphql"));
    assert.equal(manifest.apps.get("smtp")?.assets, join(dir, "apps/smtp"));
    assert.equal(getServiceAssetsDir("audit"), join(dir, "services/audit"));
  });

  it("does not find a service that is not in the manifest", () => {
    writeManifest({ version: 1, graphql: "graphql", services: {}, apps: {} });
    assert.throws(() => getServiceAssetsDir("audit"), /Service "audit" is not listed/);
  });

  it("rejects a manifest with unknown fields", () => {
    writeManifest({ version: 1, graphql: "graphql", services: {}, apps: {}, extra: true });
    assert.throws(() => loadPlatformManifest());
  });

  it("reports a missing manifest", () => {
    process.env[PLATFORM_MANIFEST_ENV] = join(workDir, "none.json");
    assert.throws(() => loadPlatformManifest(), /Platform manifest not found/);
  });

  it("in a client project takes the manifest of the installed zaytra package", () => {
    writeFileSync(join(workDir, "zaytra.yml"), "global: {}\n");
    writeFileSync(join(workDir, "package.json"), "{}");
    const packageDir = join(workDir, "node_modules", "zaytra");
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(
      join(packageDir, "package.json"),
      JSON.stringify({ name: "zaytra", exports: { "./package.json": "./package.json" } }),
    );
    process.env.CONFIG_FILE = join(workDir, "zaytra.yml");
    assert.equal(platformManifestPath(), join(packageDir, "dist", "platform.json"));
  });

  it("in the framework monorepo takes the manifest from .zaytra/build", () => {
    writeFileSync(join(workDir, "zaytra.yml"), "global: {}\n");
    mkdirSync(join(workDir, "packages", "zaytra"), { recursive: true });
    writeFileSync(join(workDir, "packages", "zaytra", "package.json"), "{}");
    process.env.CONFIG_FILE = join(workDir, "zaytra.yml");
    assert.equal(platformManifestPath(), join(workDir, ".zaytra", "build", "platform.json"));
  });
});
