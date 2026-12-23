import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { adminDevAssetOrigins, ADMIN_DEV_ENV } from "./admin-dev.js";
import { loadAdminExtensions } from "./admin-extensions.js";
import { clearPlatformManifestCache, PLATFORM_MANIFEST_ENV } from "./platform-manifest.js";
import {
  clearUnitRegistryCache,
  getRegisteredApp,
  getRegisteredService,
  getServiceAssetsDir,
  loadUnitRegistry,
} from "./unit-registry.js";

let projectDir: string;
const savedEnv = { ...process.env };

const unit = (dir: string) => ({ entry: `${dir}/runtime.js`, assets: dir });

function writeJson(file: string, value: unknown): string {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
  return file;
}

function writePlatform(services: Record<string, unknown>, apps: Record<string, unknown> = {}) {
  const manifest = writeJson(join(projectDir, "node_modules/zaytra/dist/platform.json"), {
    version: 1,
    graphql: "graphql",
    services,
    apps,
  });
  process.env[PLATFORM_MANIFEST_ENV] = manifest;
  return manifest;
}

function writeProject(services: Record<string, unknown>, apps: Record<string, unknown> = {}) {
  return writeJson(join(projectDir, ".zaytra/build/project.json"), { version: 1, services, apps });
}

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), "zaytra-unit-registry-"));
  writeFileSync(join(projectDir, "zaytra.yml"), "global: {}\n");
  process.env.CONFIG_FILE = join(projectDir, "zaytra.yml");
  clearPlatformManifestCache();
  clearUnitRegistryCache();
});

afterEach(() => {
  process.env = { ...savedEnv };
  clearPlatformManifestCache();
  clearUnitRegistryCache();
  rmSync(projectDir, { recursive: true, force: true });
});

describe("loadUnitRegistry", () => {
  it("merges platform services and Apps with project units", () => {
    writePlatform({ iam: unit("services/iam") }, { "zaytra-smtp": unit("apps/zaytra-smtp") });
    const project = writeProject({ billing: unit("services/billing") }, { crm: unit("apps/crm") });

    const registry = loadUnitRegistry();
    assert.deepEqual([...registry.services.keys()], ["iam", "billing"]);
    assert.equal(registry.services.get("iam")?.origin, "platform");
    assert.equal(getRegisteredService("billing").origin, "project");
    assert.equal(getRegisteredService("billing").manifest, project);
    assert.equal(
      getServiceAssetsDir("billing"),
      join(projectDir, ".zaytra/build/services/billing"),
    );
    assert.equal(
      getRegisteredApp("crm").entry,
      join(projectDir, ".zaytra/build/apps/crm/runtime.js"),
    );
  });

  it("without project.json contains only the platform", () => {
    const platform = writePlatform({ iam: unit("services/iam") });
    assert.deepEqual(loadUnitRegistry().manifests, [platform]);
  });

  it("rejects a client service with a platform service name", () => {
    writePlatform({ iam: unit("services/iam") });
    writeProject({ iam: unit("services/iam") });
    assert.throws(
      () => loadUnitRegistry(),
      /Service "iam" is defined both by the platform .* and by the project/,
    );
  });

  it("rejects a client App with a built-in App code", () => {
    writePlatform({}, { "zaytra-smtp": unit("apps/zaytra-smtp") });
    writeProject({}, { "zaytra-smtp": unit("apps/zaytra-smtp") });
    assert.throws(() => loadUnitRegistry(), /App "zaytra-smtp" is defined both/);
  });

  it("names both manifests for an unknown service", () => {
    const platform = writePlatform({});
    const project = writeProject({});
    assert.throws(
      () => getRegisteredService("billing"),
      (error: Error) =>
        error.message === `Service "billing" is not listed in ${platform} or ${project}`,
    );
  });
});

describe("loadAdminExtensions", () => {
  const manifestFile = () => join(projectDir, ".zaytra/build/admin/extensions.json");
  const remote = (module: string) => ({
    manifestUrl: `/_zaytra/admin/modules/${module}/mf-manifest.json`,
    contentHash: "a".repeat(64),
  });

  it("without a built admin returns an empty list", () => {
    assert.deepEqual(loadAdminExtensions(), []);
  });

  it("reads extensions.json and fills the description with default values", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: remote("billing"),
          extension: {
            displayName: "Billing",
            page: { module: "./page" },
            navigation: [{ id: "invoices", label: "Invoices", path: "invoices" }],
          },
        },
        {
          module: "crm",
          owner: { kind: "app", code: "crm" },
          remote: remote("crm"),
          locales: ["en", "ru"],
          extension: { displayName: "CRM" },
        },
      ],
    });
    const [billing, crm] = loadAdminExtensions();
    assert.deepEqual(billing, {
      module: "billing",
      owner: { kind: "service", code: "billing" },
      remote: remote("billing"),
      locales: [],
      extension: {
        displayName: "Billing",
        description: "",
        sdkVersionRange: "^4.0.0",
        page: { module: "./page" },
        navigation: [
          { id: "invoices", label: "Invoices", path: "invoices", order: 100, domain: "system" },
        ],
        modals: [],
        slots: [],
        requiredPermissions: [],
      },
    });
    assert.equal(crm?.owner.kind, "app");
    assert.deepEqual(crm?.locales, ["en", "ru"]);
  });

  it("rejects an invalid language code", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: remote("billing"),
          locales: ["English"],
          extension: { displayName: "Billing" },
        },
      ],
    });
    assert.throws(
      () => loadAdminExtensions(),
      /extensions\.0\.locales\.0: Expected a language code/,
    );
  });

  it("rejects an invalid contentHash", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: { manifestUrl: "/billing/mf-manifest.json", contentHash: "short" },
          extension: { displayName: "Billing" },
        },
      ],
    });
    assert.throws(() => loadAdminExtensions(), /extensions\.0\.remote\.contentHash/);
  });

  it("rejects a slot that the shell does not declare", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: remote("billing"),
          extension: {
            displayName: "Billing",
            slots: [{ id: "tab", slot: "project.overview.unknown", module: "./tab" }],
          },
        },
      ],
    });
    assert.throws(
      () => loadAdminExtensions(),
      /Slot "project\.overview\.unknown" is not declared by the shell/,
    );
  });

  it("requires an App module to be named by the App code", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "crm-ui",
          owner: { kind: "app", code: "crm" },
          remote: remote("crm-ui"),
          extension: { displayName: "CRM" },
        },
      ],
    });
    assert.throws(() => loadAdminExtensions(), /must be named after the App/);
  });

  it("rejects a repeated module", () => {
    const entry = {
      module: "billing",
      owner: { kind: "service", code: "billing" },
      remote: remote("billing"),
      extension: { displayName: "Billing" },
    };
    writeJson(manifestFile(), { version: 1, extensions: [entry, entry] });
    assert.throws(() => loadAdminExtensions(), /"service:billing" is listed more than once/);
  });

  it("SC-aexa: a service module cannot require installation scopes", () => {
    writeJson(manifestFile(), {
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: remote("billing"),
          extension: {
            displayName: "Billing",
            slots: [
              {
                id: "tab",
                slot: "project.settings.tabs",
                module: "./settings-tab",
                label: "Billing",
                requiredScopes: ["billing.read"],
              },
            ],
          },
        },
      ],
    });
    assert.throws(
      () => loadAdminExtensions(),
      /requiredScopes.*only Apps have installation scopes.*requiredPermissions/,
    );
  });

  describe("dev-descriptors zaytra admin dev", () => {
    const devFile = () => join(projectDir, ".zaytra/build/admin/extensions.dev.json");
    const manifest = (manifestUrl: string) => ({
      version: 1,
      extensions: [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          remote: { manifestUrl, contentHash: "b".repeat(64) },
          extension: { displayName: "Billing" },
        },
      ],
    });

    beforeEach(() => {
      writeJson(manifestFile(), manifest("/_zaytra/admin/modules/billing/mf-manifest.json"));
      writeJson(devFile(), manifest("http://localhost:3201/billing/mf-manifest.json"));
    });

    it("without ZAYTRA_ADMIN_DEV takes extensions.json and an empty dev origin list", () => {
      assert.equal(
        loadAdminExtensions()[0]?.remote.manifestUrl,
        "/_zaytra/admin/modules/billing/mf-manifest.json",
      );
      assert.deepEqual(adminDevAssetOrigins(projectDir), []);
    });

    it("with ZAYTRA_ADMIN_DEV=1 takes dev descriptors and their origins", () => {
      process.env[ADMIN_DEV_ENV] = "1";
      assert.equal(
        loadAdminExtensions()[0]?.remote.manifestUrl,
        "http://localhost:3201/billing/mf-manifest.json",
      );
      assert.deepEqual(adminDevAssetOrigins(projectDir), ["http://localhost:3201"]);
    });
  });
});
