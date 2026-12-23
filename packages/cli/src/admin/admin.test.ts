import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { ADMIN_LOCALES_MODULE, CONTENT_HASH_PATTERN } from "@zaytra/admin-contract";
import { AdminExtensionsManifestSchema } from "@zaytra/service-config/platform";
import {
  assertProjectReact,
  buildAdminModules,
  pruneRemoteOutput,
  type AdminBuildContext,
} from "./build.js";
import { generateAdminDocuments } from "./codegen.js";
import { importAdminModuleConfig, resolveAdminModule } from "./config.js";
import { adminManifestUrl } from "./conventions.js";
import { startAdminDev } from "./dev.js";
import { discoverAdminModules, type AdminModuleSource } from "./discovery.js";
import {
  computeContentHash,
  createExtensionsManifest,
  normalizeMfManifest,
} from "./extensions-manifest.js";
import { discoverAdminLocales, localesModuleSource } from "./locales.js";
import { adminSharedConfig } from "./rspack-config.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../test-fixtures/admin-project");
const temporary: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-admin-"));
  temporary.push(dir);
  return dir;
}

/** Copy of the fixture in a temporary directory: build and codegen write files. */
function fixtureCopy(): string {
  const root = join(tempDir(), "project");
  cpSync(FIXTURE, root, { recursive: true });
  return root;
}

function context(root: string, overrides: Partial<AdminBuildContext> = {}): AdminBuildContext {
  const work = tempDir();
  return {
    root,
    buildDir: join(work, "build"),
    workDir: join(work, "work"),
    framework: false,
    services: new Set(["billing"]),
    apps: new Set(["crm"]),
    ...overrides,
  };
}

function writeFile(file: string, contents: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

after(() => {
  for (const dir of temporary) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("discoverAdminModules", () => {
  it("finds admin/<module>/ and apps/<code>/admin/ modules with extension.ts", () => {
    const modules = discoverAdminModules({ root: FIXTURE, framework: false });
    assert.deepEqual(
      modules.map(({ module, kind, app }) => ({ module, kind, app })),
      [
        { module: "billing", kind: "service", app: undefined },
        { module: "crm", kind: "app", app: "crm" },
      ],
    );
    assert.equal(modules[0]!.dir, join(FIXTURE, "admin/billing"));
    assert.equal(modules[1]!.dir, join(FIXTURE, "apps/crm/admin"));
  });

  it("does not scan admin/ in the framework monorepo: the shell lives there", () => {
    const modules = discoverAdminModules({ root: FIXTURE, framework: true });
    assert.deepEqual(
      modules.map(({ module }) => module),
      ["crm"],
    );
  });

  it("rejects the same module name in admin/ and apps/", () => {
    const root = tempDir();
    writeFile(join(root, "admin/crm/extension.ts"), "export default {};");
    writeFile(join(root, "apps/crm/admin/extension.ts"), "export default {};");
    assert.throws(
      () => discoverAdminModules({ root, framework: false }),
      /Admin module "crm" is defined twice/,
    );
  });

  it("rejects a module directory that is not kebab-case", () => {
    const root = tempDir();
    writeFile(join(root, "admin/Billing/extension.ts"), "export default {};");
    assert.throws(() => discoverAdminModules({ root, framework: false }), /kebab-case/);
  });
});

describe("extension.ts", () => {
  const [billing, crm] = discoverAdminModules({ root: FIXTURE, framework: false }) as [
    AdminModuleSource,
    AdminModuleSource,
  ];

  it("loads via esbuild with local imports and a zaytra/admin stub", async () => {
    const value = (await importAdminModuleConfig(billing.configFile, tempDir())) as {
      service: string;
      extension: { navigation: { id: string }[] };
    };
    assert.equal(value.service, "billing");
    assert.deepEqual(
      value.extension.navigation.map(({ id }) => id),
      ["invoices"],
    );
  });

  it("is validated by the schema and yields the owner and absolute exposes", async () => {
    const resolved = resolveAdminModule(
      billing,
      await importAdminModuleConfig(billing.configFile, tempDir()),
    );
    assert.deepEqual(resolved.owner, { kind: "service", code: "billing" });
    assert.equal(resolved.exposes["./page"], join(billing.dir, "src/page.tsx"));
    assert.equal(resolved.config.extension.navigation[0]!.domain, "billing");

    const app = resolveAdminModule(crm, await importAdminModuleConfig(crm.configFile, tempDir()));
    assert.deepEqual(app.owner, { kind: "app", code: "crm" });
  });

  it("requires a default export", async () => {
    const root = tempDir();
    const file = join(root, "extension.ts");
    writeFile(file, "export const config = {};");
    await assert.rejects(importAdminModuleConfig(file, tempDir()), /must export the module config/);
  });

  const config = {
    service: "billing",
    exposes: { "./page": "./src/page.tsx" },
    extension: { displayName: "Billing", page: { module: "./page" } },
  };

  it("an admin/<module>/ module must name a service", () => {
    const { service: _service, ...withoutService } = config;
    assert.throws(() => resolveAdminModule(billing, withoutService), /must name its owner service/);
  });

  it("SC-aexa: a service module does not require installation scopes", () => {
    assert.throws(
      () =>
        resolveAdminModule(billing, {
          ...config,
          exposes: { "./page": "./src/page.tsx", "./settings-tab": "./src/settings-tab.tsx" },
          extension: {
            ...config.extension,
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
        }),
      /requiredScopes.*only Apps have installation scopes.*requiredPermissions/,
    );
  });

  it("a UI App does not set a service", () => {
    assert.throws(
      () => resolveAdminModule(crm, { ...config, exposes: { "./page": "./src/page.tsx" } }),
      /remove the service field/,
    );
  });

  it("an exposed file exists and lies inside the module directory", () => {
    assert.throws(
      () => resolveAdminModule(billing, { ...config, exposes: { "./page": "./src/missing.tsx" } }),
      /missing file/,
    );
    assert.throws(
      () => resolveAdminModule(billing, { ...config, exposes: { "./page": "../crm/page.tsx" } }),
      /must be inside/,
    );
  });

  it("a schema error names the file and the field", () => {
    assert.throws(
      () =>
        resolveAdminModule(billing, {
          ...config,
          extension: {
            ...config.extension,
            slots: [{ id: "x", slot: "unknown.slot", module: "./page" }],
          },
        }),
      (error: Error) =>
        error.message.includes(billing.configFile) &&
        error.message.includes('Slot "unknown.slot" is not declared'),
    );
  });
});

describe("locales", () => {
  it("finds <lang>.json and generates the catalogs module", () => {
    const locales = discoverAdminLocales(join(FIXTURE, "admin/billing"));
    assert.deepEqual(
      locales.map(({ locale }) => locale),
      ["en", "en-GB"],
    );
    const source = localesModuleSource(locales);
    assert.match(source, /"en": \(\) => import\(".*locales\/en\.json"\)/);
    assert.match(source, /export default async function loadMessages\(locale\)/);
  });

  it("without a locales/ directory there are no languages", () => {
    assert.deepEqual(discoverAdminLocales(join(FIXTURE, "apps/crm/admin")), []);
  });

  it("rejects an invalid file name and a non-flat catalog", () => {
    const dir = tempDir();
    writeFile(join(dir, "locales/english.json"), "{}");
    assert.throws(() => discoverAdminLocales(dir), /named <lang>\.json/);
    const nested = tempDir();
    writeFile(join(nested, "locales/en.json"), JSON.stringify({ a: { b: "c" } }));
    assert.throws(() => discoverAdminLocales(nested), /flat JSON object/);
  });
});

describe("contentHash and extensions.json", () => {
  it("contentHash is the SHA-256 of the manifest bytes", () => {
    const file = join(tempDir(), "mf-manifest.json");
    writeFileSync(file, '{"id":"x"}');
    assert.equal(computeContentHash(file), sha256(file));
    assert.match(computeContentHash(file), CONTENT_HASH_PATTERN);
  });

  it("the order of shared in the manifest does not affect the hash", () => {
    const first = join(tempDir(), "mf-manifest.json");
    const second = join(tempDir(), "mf-manifest.json");
    writeFileSync(
      first,
      JSON.stringify({ shared: [{ id: "a:react" }, { id: "a:react-intl" }], exposes: [] }),
    );
    writeFileSync(
      second,
      JSON.stringify({ shared: [{ id: "a:react-intl" }, { id: "a:react" }], exposes: [] }),
    );
    normalizeMfManifest(first);
    normalizeMfManifest(second);
    assert.equal(computeContentHash(first), computeContentHash(second));
  });

  const entry = (module: string) => ({
    module,
    owner: { kind: "service" as const, code: "billing" },
    remote: { manifestUrl: adminManifestUrl(module), contentHash: "a".repeat(64) },
    locales: [],
    extension: { displayName: module },
  });

  it("sorts modules and validates the apps service schema", () => {
    const manifest = createExtensionsManifest([entry("zeta"), entry("alpha")]);
    assert.deepEqual(
      manifest.extensions.map(({ module }) => module),
      ["alpha", "zeta"],
    );
    assert.equal(
      manifest.extensions[0]!.remote.manifestUrl,
      "/_zaytra/admin/modules/alpha/mf-manifest.json",
    );
    assert.throws(
      () => createExtensionsManifest([entry("alpha"), entry("alpha")]),
      /more than once/,
    );
  });

  it("shared is a singleton without own copies, shell versions", () => {
    const shared = adminSharedConfig();
    assert.deepEqual(shared["zaytra/admin"], {
      singleton: true,
      import: false,
      requiredVersion: "^4.0.0",
    });
    assert.ok(shared["@apollo/client/react"]);
    assert.match(shared.react!.requiredVersion, /^\^\d+\.\d+\.\d+/);
  });
});

describe("zaytra admin build", () => {
  it("SC-pj8f: builds the fixture into remotes and writes extensions.json", async () => {
    const build = context(FIXTURE);
    // The directory of a removed module is deleted during the build.
    writeFile(join(build.buildDir, "admin/removed/mf-manifest.json"), "{}");

    const result = await buildAdminModules(build);
    const manifest = AdminExtensionsManifestSchema.parse(
      JSON.parse(readFileSync(result.extensionsFile, "utf8")),
    );
    assert.deepEqual(
      manifest.extensions.map(({ module, owner, locales }) => ({ module, owner, locales })),
      [
        {
          module: "billing",
          owner: { kind: "service", code: "billing" },
          locales: ["en", "en-GB"],
        },
        { module: "crm", owner: { kind: "app", code: "crm" }, locales: [] },
      ],
    );
    assert.equal(existsSync(join(build.buildDir, "admin/removed")), false);

    for (const extension of manifest.extensions) {
      const outputDir = join(build.buildDir, "admin", extension.module);
      const manifestFile = join(outputDir, "mf-manifest.json");
      assert.equal(extension.remote.manifestUrl, adminManifestUrl(extension.module));
      assert.equal(extension.remote.contentHash, sha256(manifestFile));

      const mf = JSON.parse(readFileSync(manifestFile, "utf8")) as {
        name: string;
        metaData: { publicPath: string; remoteEntry: { name: string } };
        exposes: { path: string; assets: { js: { sync: string[]; async: string[] } } }[];
        shared: { name: string; singleton: boolean }[];
      };
      assert.equal(mf.name, `zaytra_${extension.owner.kind}_${extension.module}`);
      assert.equal(mf.metaData.publicPath, "auto");
      // All file names contain a content hash: the manifest hash pins the whole remote.
      const files = [
        mf.metaData.remoteEntry.name,
        ...mf.exposes.flatMap(({ assets }) => [...assets.js.sync, ...assets.js.async]),
      ];
      for (const file of files) {
        assert.match(file, /\.[a-f0-9]{16}\.js$/);
        assert.ok(existsSync(join(outputDir, file)), file);
      }
      assert.ok(mf.shared.every(({ singleton }) => singleton));
      const exposed = mf.exposes.map(({ path }) => path).sort();
      assert.deepEqual(
        exposed,
        extension.module === "billing"
          ? [ADMIN_LOCALES_MODULE, "./page", "./settings-tab"]
          : ["./page"],
      );
    }
    // Shared with `import: false` do not end up in the remote: module chunks weigh kilobytes, the
    // only large one is `remoteEntry` with the Module Federation runtime.
    const billingDir = join(build.buildDir, "admin/billing");
    const size = readdirSync(billingDir)
      .filter((name) => name.endsWith(".js") && !name.startsWith("remoteEntry."))
      .reduce((total, name) => total + statSync(join(billingDir, name)).size, 0);
    assert.ok(size < 16 * 1024, `billing chunks are ${size} bytes`);

    // Rebuilding without changes yields the same contentHash.
    const again = await buildAdminModules(build);
    assert.deepEqual(
      again.entries.map(({ remote }) => remote.contentHash),
      result.entries.map(({ remote }) => remote.contentHash),
    );
  });

  it("rejects an unknown owner service", async () => {
    await assert.rejects(
      buildAdminModules(context(FIXTURE, { services: new Set() })),
      /service "billing" is not a service of the platform or the project/,
    );
  });

  it("an empty project writes an empty extensions.json", async () => {
    const build = context(tempDir());
    const result = await buildAdminModules(build);
    assert.deepEqual(JSON.parse(readFileSync(result.extensionsFile, "utf8")), {
      version: 1,
      extensions: [],
    });
  });
});

describe("files of the previous build", () => {
  it("one generation remains: manifest files and the assets of their chunks", () => {
    const dir = tempDir();
    writeFile(
      join(dir, "mf-manifest.json"),
      JSON.stringify({
        metaData: { remoteEntry: { name: "remoteEntry.1111111111111111.js" } },
        exposes: [{ assets: { js: { sync: ["page.2222222222222222.js"], async: [] } } }],
      }),
    );
    writeFile(join(dir, "remoteEntry.1111111111111111.js"), "");
    writeFile(join(dir, "page.2222222222222222.js"), 'const logo = "assets/logo.3333.png";');
    writeFile(join(dir, "assets/logo.3333.png"), "");
    writeFile(join(dir, "page.0000000000000000.js"), "");
    writeFile(join(dir, "assets/old.4444.png"), "");

    pruneRemoteOutput(dir);
    assert.deepEqual(readdirSync(dir, { recursive: true }).map(String).sort(), [
      "assets",
      join("assets", "logo.3333.png"),
      "mf-manifest.json",
      "page.2222222222222222.js",
      "remoteEntry.1111111111111111.js",
    ]);
  });
});

describe("project React version", () => {
  const project = (version: string) => {
    const root = tempDir();
    writeFile(join(root, "package.json"), "{}");
    writeFile(
      join(root, "node_modules/react/package.json"),
      JSON.stringify({ name: "react", version }),
    );
    return root;
  };

  it("the project's react major matches the shell React", () => {
    assert.doesNotThrow(() => assertProjectReact(project("19.0.0")));
    assert.throws(() => assertProjectReact(project("18.3.1")), /does not match react@19/);
  });
});

describe("zaytra admin dev", () => {
  it("serves the build with CORS and writes dev descriptors", async () => {
    const build = context(FIXTURE);
    const session = await startAdminDev(build, { port: 0, log: () => {}, error: () => {} });
    try {
      await session.ready;
      // Dev descriptors do not end up in the build's extensions.json.
      assert.ok(!existsSync(join(build.buildDir, "admin/extensions.json")));
      const manifest = AdminExtensionsManifestSchema.parse(
        JSON.parse(readFileSync(join(build.buildDir, "admin/extensions.dev.json"), "utf8")),
      );
      const billing = manifest.extensions.find(({ module }) => module === "billing")!;
      assert.equal(billing.remote.manifestUrl, `${session.origin}/billing/mf-manifest.json`);
      const response = await fetch(billing.remote.manifestUrl);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(billing.remote.contentHash, createHash("sha256").update(bytes).digest("hex"));
      assert.equal(
        (await fetch(`${session.origin}/..%2f..%2fwork%2fbilling%2flocales.mjs`)).status,
        404,
      );
    } finally {
      await session.close();
    }
  });
});

describe("zaytra admin codegen", () => {
  it("writes TypedDocumentNode to <module>/__generated__/graphql.ts", async () => {
    const root = fixtureCopy();
    const written = await generateAdminDocuments({
      root,
      framework: false,
      schema: join(root, "schema.graphql"),
    });
    assert.deepEqual(written, ["admin/billing/__generated__/graphql.ts"]);
    const generated = readFileSync(join(root, written[0]!), "utf8");
    assert.match(generated, /export type BillingInvoicesQuery = /);
    assert.match(
      generated,
      /BillingInvoicesDocument = .* as unknown as DocumentNode<BillingInvoicesQuery, BillingInvoicesQueryVariables>/s,
    );
  });
});
