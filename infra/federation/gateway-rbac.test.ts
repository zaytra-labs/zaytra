import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearConfigCache } from "@zaytra/service-config";
import {
  clearPlatformManifestCache,
  clearUnitRegistryCache,
} from "@zaytra/service-config/platform";
import { validateAuthorizeInput } from "@zaytra/rbac";
import { initializeGatewayRbac, serviceContributions } from "./gateway-rbac.js";
it("SC-crb1: the gateway loads the RBAC of a client service from the project manifest", async () => {
  const root = mkdtempSync(join(tmpdir(), "gateway-rbac-"));
  const configFile = process.env.CONFIG_FILE;
  const platformFile = process.env.ZAYTRA_PLATFORM_MANIFEST;
  const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value));
  try {
    write(join(root, "zaytra.yml"), {
      global: { environment: "development", log_level: "info", runtime: "core", instance: "local" },
      services: { billing: {} },
      runtimes: {
        core: {
          roles: ["api"],
          services: ["billing"],
          broker: { base_url: "http://localhost:10000" },
        },
      },
    });
    write(join(root, "platform.json"), { version: 1, graphql: "graphql", services: {}, apps: {} });
    mkdirSync(join(root, ".zaytra/build"), { recursive: true });
    write(join(root, ".zaytra/build/project.json"), {
      version: 1,
      services: { billing: { entry: "runtime.mjs", assets: "." } },
      apps: {},
    });
    writeFileSync(
      join(root, ".zaytra/build/runtime.mjs"),
      'export const runtimeDeclaration = {service:"billing", contributions:{rbac:{resources:{"project.gateway-test":{displayName:"Test",description:"Test"}}}}};',
    );
    process.env.CONFIG_FILE = join(root, "zaytra.yml");
    process.env.ZAYTRA_PLATFORM_MANIFEST = join(root, "platform.json");
    clearConfigCache();
    clearPlatformManifestCache();
    clearUnitRegistryCache();
    await initializeGatewayRbac();
    assert.equal(
      validateAuthorizeInput({
        resource: "project.gateway-test",
        domain: "project:00000000-0000-4000-8000-000000000001",
        action: "read",
      }).success,
      true,
    );
  } finally {
    if (configFile === undefined) {
      delete process.env.CONFIG_FILE;
    } else {
      process.env.CONFIG_FILE = configFile;
    }
    if (platformFile === undefined) {
      delete process.env.ZAYTRA_PLATFORM_MANIFEST;
    } else {
      process.env.ZAYTRA_PLATFORM_MANIFEST = platformFile;
    }
    clearConfigCache();
    clearPlatformManifestCache();
    clearUnitRegistryCache();
    rmSync(root, { recursive: true, force: true });
  }
});

it("SC-crb2: the gateway reads RBAC contributions of a generated defineService entry", () => {
  const rbac = { resources: { "project.generated": { displayName: "Test", description: "Test" } } };
  const contributions = serviceContributions(
    "billing",
    {
      loadGeneratedDeclaration: (directory: string) => {
        assert.equal(directory, "/assets/billing");
        return { service: "billing", contributions: { rbac } };
      },
      loadServiceDefinition: () => Promise.resolve({}),
    },
    "/assets/billing",
  );
  assert.deepEqual(contributions, { rbac });
  assert.equal(
    serviceContributions(
      "billing",
      { loadGeneratedDeclaration: () => ({ service: "billing" }) },
      "/assets/billing",
    ),
    undefined,
  );
  assert.throws(
    () =>
      serviceContributions(
        "billing",
        { loadGeneratedDeclaration: () => ({ service: "orders" }) },
        "/assets/billing",
      ),
    /foreign generated declaration/,
  );
});

it("SC-crb2: the gateway reads RBAC contributions of an explicit defineService export", () => {
  const rbac = { resources: { "project.defined": { displayName: "Test", description: "Test" } } };
  const definition = {
    name: "billing",
    options: { contributions: { rbac } },
    [Symbol.for("zaytra.service-definition")]: true,
  };
  assert.deepEqual(serviceContributions("billing", { default: definition }, "."), { rbac });
  assert.throws(() => serviceContributions("billing", {}, "."), /no runtime declaration/);
});
