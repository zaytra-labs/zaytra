import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { defineAppManifest } from "@zaytra/app-sdk";

let root: string;
let environment: NodeJS.ProcessEnv;

const manifest = (code: string) =>
  defineAppManifest({
    schemaVersion: 2,
    http: { public: false },
    code,
    version: "1.0.0",
    displayName: code,
    description: "Startup test",
    icon: { url: `/app-icons/${code}.svg`, alt: code },
    lifecycle: {
      readinessAction: "readiness",
      checkReadinessAction: "checkReadiness",
      installWorkflow: "install",
      updateWorkflow: "update",
      uninstallWorkflow: "uninstall",
    },
    workflows: { install: {}, update: {}, uninstall: {} },
    secrets: { adminWritable: [] },
  });

function write(file: string, content: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** Writes the built units of one manifest; `defines` is the code in the App's own definition. */
function build(
  file: string,
  apps: Record<string, { defines?: string; sandboxOnly?: boolean }>,
): string {
  const units: Record<string, unknown> = {};
  for (const [directory, { defines = directory, sandboxOnly }] of Object.entries(apps)) {
    units[directory] = { entry: `apps/${directory}/index.mjs`, assets: `apps/${directory}` };
    write(
      join(dirname(file), "apps", directory, "index.mjs"),
      `export default {
        manifest: ${JSON.stringify(manifest(defines))},
        ${sandboxOnly ? "sandboxOnly: true," : ""}
        create: () => ({ register: async () => {}, start: async () => {}, stop: async () => {} }),
      };`,
    );
  }
  const shared = file.endsWith("platform.json") ? { graphql: "graphql" } : {};
  return write(file, JSON.stringify({ version: 1, ...shared, services: {}, apps: units }));
}

const platform = (apps: Parameters<typeof build>[1]) =>
  build(join(root, "platform", "platform.json"), apps);
const project = (apps: Parameters<typeof build>[1]) =>
  build(join(root, ".zaytra", "build", "project.json"), apps);

function configure(applications: Record<string, unknown>, mode = "development"): void {
  write(
    join(root, "zaytra.yml"),
    JSON.stringify({
      global: { environment: mode, log_level: "info", runtime: "jobs", instance: "test" },
      runtimes: {
        api: {
          services: ["apps"],
          roles: ["api"],
          broker: { base_url: "http://127.0.0.1:8080" },
        },
        jobs: { services: ["apps"], roles: ["scheduler"] },
      },
      services: { apps: { applications } },
    }),
  );
}

/** The host with its real registry; the broker and the database are not reached at startup. */
async function createHost() {
  const { AppsRuntimeHost } = await import("./AppsRuntimeHost.js");
  const { AppRuntimeRegistry } = await import("./AppRuntimeRegistry.js");
  const registry = new AppRuntimeRegistry();
  const factory = { create: () => ({}) };
  const brokerFactory = {
    ...factory,
    release: async () => undefined,
    hasReadOnlyAction: () => true,
    hasRegisteredAction: () => true,
    hasRegisteredWorkflow: () => true,
  };
  const unused = {} as never;
  const host = new AppsRuntimeHost(
    unused,
    unused,
    brokerFactory as never,
    registry,
    factory as never,
    factory as never,
    factory as never,
    unused,
    { stop: async () => undefined } as never,
    unused,
    unused,
    { violations: () => [], get: () => undefined } as never,
    unused,
    unused,
  );
  const running = () =>
    registry
      .list()
      .filter(({ status }) => status === "READY")
      .map(({ definition }) => definition.manifest.code);
  return { host, registry, running };
}

beforeEach(() => {
  environment = { ...process.env };
  root = mkdtempSync(join(tmpdir(), "zaytra-apps-host-"));
  write(join(root, "package.json"), "{}");
  process.env.CONFIG_FILE = join(root, "zaytra.yml");
  process.env.ZAYTRA_PLATFORM_MANIFEST = join(root, "platform", "platform.json");
  // Configuration, unit manifests and discovered Apps are cached for the life of a process.
  jest.resetModules();
});

afterEach(() => {
  process.env = environment;
  rmSync(root, { recursive: true, force: true });
});

describe("the set of Apps a deployment starts", () => {
  it("SC-apd1: an App definition with a foreign code stops startup before registration", async () => {
    platform({ alpha: {}, mailer: { defines: "smtp" } });
    configure({ alpha: {}, mailer: {} });
    const { host, registry } = await createHost();

    await expect(host.start()).rejects.toThrow(
      'App directory "mailer" must contain App "mailer", but its manifest defines "smtp"',
    );
    expect(registry.list()).toHaveLength(0);
    expect(host.isReady()).toBe(false);
  });

  it("SC-apd2: a test App starts in a sandbox and stops the startup of a live environment", async () => {
    const approval = {
      owner: "messaging",
      supplier: "Example",
      version: "1.0.0",
      data: "recipient address",
    };
    platform({ simulator: { sandboxOnly: true } });
    configure({ simulator: { approval } });
    const sandbox = await createHost();
    await sandbox.host.start();
    expect(sandbox.running()).toEqual(["simulator"]);

    jest.resetModules();
    configure({ simulator: { approval } }, "production");
    const live = await createHost();
    await expect(live.host.start()).rejects.toThrow('Sandbox-only App "simulator"');
    expect(live.registry.list()).toHaveLength(0);
  });

  it("SC-apd5: an App outside both manifests stops startup and names them", async () => {
    const manifests = [platform({ alpha: {} }), project({ crm: {} })];
    configure({ alpha: {}, mailer: {} });
    const { host, registry } = await createHost();

    await expect(host.start()).rejects.toThrow(
      `App "mailer" is not listed in ${manifests.join(" or ")}`,
    );
    expect(registry.list()).toHaveLength(0);
  });

  it("SC-apd7: an App of the client project starts with the enabled platform Apps", async () => {
    platform({ alpha: {}, beta: {}, gamma: {} });
    project({ crm: {} });
    configure({ alpha: {}, beta: { enabled: false }, crm: {} });
    const { host, running } = await createHost();

    await host.start();
    expect(running()).toEqual(["alpha", "crm"]);
  });
});
