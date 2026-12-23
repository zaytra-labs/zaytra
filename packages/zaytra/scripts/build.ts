/**
 * Build of the published `zaytra` package.
 *
 * A single multi-entry ESM build with shared chunks: subpath exports, platform services and Apps,
 * bootstrap, the gateway config, the `zaytra-runtime` launcher, the `zaytra` CLI command and the DBOS CLI.
 * The platform specs and public documentation are copied into `dist/specs/`, the agent skills of
 * `skills/` into `dist/skills/`. Internal `@zaytra/*` and
 * `@dbos-inc/*` are bundled in, third-party packages stay external and become `dependencies`
 * of the package. Next, the admin shell (Next standalone) is built into `dist/admin-shell/`; packages that
 * its server loads from `node_modules` also become `dependencies` (`scripts/admin-shell.ts`). The monorepo must be built before this (`yarn zaytra build`): DBOS is built
 * together with the packages, and the `.d.ts` of internal packages are needed for the `zaytra` types.
 *
 * Flags: `--write-dependencies` updates `dependencies` in package.json instead of checking them,
 * `--no-types` skips `.d.ts` and API reports.
 */

import { build, type Metafile, type Plugin } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_MANIFEST_FILE } from "@zaytra/service-config/platform";
import {
  copySharedSchema,
  createPlatformManifest,
  writeJsonFile,
  type BuiltUnit,
} from "../../cli/src/platform-manifest.js";
import { discoverProjectUnits, type ProjectUnit } from "../../cli/src/project-units.js";
import {
  generateProjectServices,
  copyServiceDeclaration,
} from "../../cli/src/service-generation/generate.js";
import { getProject } from "../../cli/src/project.js";
import { PACKAGE_SKILLS_DIR, packagePlatformSkills } from "../../cli/src/skills/distribution.js";
import { PACKAGE_SPECS_DIR, packagePlatformSpecs } from "../../cli/src/specs/distribution.js";
import { copyUnitAssets } from "../../cli/src/scripts/build-services.js";
import { unitEntryFile, unitEntrySource } from "../../cli/src/unit-conventions.js";
import { buildAdminShell } from "./admin-shell.js";
import { buildAdminSdk } from "./admin-sdk.js";
import {
  collectDependencies,
  mergeShellDependencies,
  withCliDependency,
  type ExternalImport,
} from "./dependencies.js";
import { buildDeclarations } from "./declarations.js";
import { listWorkspaces, splitSpecifier, workspaceSource } from "./workspaces.js";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = resolve(packageDir, "../..");
const distDir = join(packageDir, "dist");
/** DBOS Transact in the monorepo (`packages/dbos/README.md`). */
const dbosRoot = join(rootDir, "packages/dbos");
const dbosDir = join(dbosRoot, "sdk");
const args = new Set(process.argv.slice(2));

/**
 * Node subpath exports of the package: export name → source `src/<name>.ts`. `zaytra/tsconfig` is the file
 * `tsconfig/base.json`, `zaytra/admin` is built in phase 6.
 */
export const NODE_SUBPATHS = [
  "runtime",
  "service",
  "workflow",
  "dbos",
  "config",
  "context",
  "rbac",
  "limits",
  "events",
  "broker",
  "graphql",
  "drizzle",
  "cache",
  "observability",
  "reference-data",
  "rich-text",
  "safe-http",
  "rate-limit",
  "phone",
  "app-sdk",
  "eslint",
] as const;

/**
 * Packages that the code loads by name at runtime rather than by import: esbuild does not see them.
 * `pino-pretty` is the logger transport in development mode.
 */
const RUNTIME_LOADED_PACKAGES: ExternalImport[] = [
  {
    specifier: "pino-pretty",
    importer: join(rootDir, "services/iam/src/api/graphql-admin/server.ts"),
  },
];

/** Monorepo units that are not part of the delivery (ADR "Delivering Zaytra to clients"). */
const EXCLUDED_UNITS = new Set(["service:bootstrap", "app:test-twilio"]);

/**
 * A module that the build substitutes: in the monorepo the DBOS CLI is looked up in the installed SDK, in the package
 * in `dist/dbos/cli.js` via a self-reference to `zaytra/package.json`.
 */
const DBOS_CLI_PATH_MODULE = join(rootDir, "packages/workflow-runtime/src/module/dbosCliPath.ts");
const PACKAGED_DBOS_CLI_PATH = `
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export function dbosCliPath() {
  const packageJson = createRequire(import.meta.url).resolve("zaytra/package.json");
  return join(dirname(packageJson), "dist", "dbos", "cli.js");
}
`;

/**
 * DBOS CJS code calls \`require\` for external packages; esbuild's ESM output does not have it, so
 * each file gets \`require\` from \`createRequire\`.
 */
const REQUIRE_BANNER =
  'import { createRequire as __zaytraCreateRequire } from "node:module";\n' +
  "const require = __zaytraCreateRequire(import.meta.url);";

function platformUnits(): ProjectUnit[] {
  return discoverProjectUnits().filter((unit) => !EXCLUDED_UNITS.has(`${unit.kind}:${unit.name}`));
}

function unitOutputDir(unit: ProjectUnit): string {
  return `${unit.kind === "app" ? "apps" : "services"}/${unit.name}`;
}

function unitEntryName(unit: ProjectUnit): string {
  return `${unitOutputDir(unit)}/${unitEntryFile(unit.kind).replace(/\.js$/, "")}`;
}

const RESOLVING = Symbol("zaytra-resolving");

function isSourceFile(path: string): boolean {
  return path.startsWith(`${rootDir}/`) && !path.includes("/node_modules/");
}

/** Internal packages are bundled from sources, other bare imports are external. */
function resolvePlugin(externalImports: ExternalImport[]): Plugin {
  const workspaces = listWorkspaces(rootDir);
  return {
    name: "zaytra-resolve",
    setup(build) {
      build.onResolve({ filter: /^@zaytra\// }, (args) => {
        const { name, subpath } = splitSpecifier(args.path);
        const workspace = workspaces.get(name);
        if (!workspace) {
          return { errors: [{ text: `Unknown internal package ${name}` }] };
        }
        return { path: workspaceSource(workspace, subpath) };
      });
      build.onResolve({ filter: /^[^./]/ }, async (args) => {
        if (args.path.startsWith("@dbos-inc/")) {
          return undefined;
        }
        if (args.kind === "entry-point" || args.pluginData === RESOLVING) {
          return undefined;
        }
        // `paths` aliases from the unit's tsconfig (for example `@src/*` in iam) point to sources.
        const resolved = await build.resolve(args.path, {
          importer: args.importer,
          resolveDir: args.resolveDir,
          kind: args.kind,
          pluginData: RESOLVING,
        });
        if (resolved.errors.length === 0 && !resolved.external && isSourceFile(resolved.path)) {
          return { path: resolved.path };
        }
        externalImports.push({ specifier: args.path, importer: args.importer });
        return { path: args.path, external: true };
      });
      build.onLoad({ filter: /dbosCliPath\.ts$/ }, (args) =>
        args.path === DBOS_CLI_PATH_MODULE
          ? { contents: PACKAGED_DBOS_CLI_PATH, loader: "js" }
          : undefined,
      );
    },
  };
}

/** An internal module must end up in exactly one output, otherwise its state would be duplicated. */
function assertSingleInstance(metafile: Metafile): void {
  const owners = new Map<string, string[]>();
  for (const [output, { inputs }] of Object.entries(metafile.outputs)) {
    for (const input of Object.keys(inputs)) {
      if (!/^(packages|services|apps|infra)\//.test(input)) {
        continue;
      }
      owners.set(input, [...(owners.get(input) ?? []), output]);
    }
  }
  const duplicated = [...owners].filter(([, outputs]) => outputs.length > 1);
  if (duplicated.length > 0) {
    throw new Error(
      `Internal modules are bundled more than once:\n${duplicated
        .map(([input, outputs]) => `  - ${input}: ${outputs.join(", ")}`)
        .join("\n")}`,
    );
  }
}

/** Named exports of the DBOS CJS module: esbuild cannot resolve `export *` from CJS statically. */
function dbosEntrySource(): string {
  const names = (specifier: string, from: string) =>
    Object.keys(
      JSON.parse(
        execFileSync(
          process.execPath,
          ["-e", `console.log(JSON.stringify(Object.keys(require(${JSON.stringify(specifier)}))))`],
          { cwd: from, encoding: "utf8" },
        ),
      ).reduce((all: Record<string, true>, name: string) => ({ ...all, [name]: true }), {}),
    ).filter((name) => name !== "__esModule" && name !== "default");
  const sdk = names("@dbos-inc/dbos-sdk", dbosDir);
  const drizzle = names(".", join(dbosRoot, "drizzle-datasource")).filter(
    (name) => !sdk.includes(name),
  );
  return [
    `export { ${sdk.join(", ")} } from "@dbos-inc/dbos-sdk";`,
    `export { ${drizzle.join(", ")} } from "@dbos-inc/drizzle-datasource";`,
  ].join("\n");
}

async function bundle(units: readonly ProjectUnit[]) {
  const entryPoints: Record<string, string> = {
    ...Object.fromEntries(
      NODE_SUBPATHS.map((name) => [name, join(packageDir, "src", `${name}.ts`)]),
    ),
    ...Object.fromEntries(units.map((unit) => [unitEntryName(unit), unitEntrySource(unit)])),
    "bootstrap/main": join(rootDir, "services/bootstrap/src/main.ts"),
    "gateway/gateway-admin.config": join(rootDir, "infra/federation/gateway-admin.config.ts"),
    "bin/runtime": join(packageDir, "src/bin/runtime.ts"),
    "bin/zaytra": join(packageDir, "src/bin/zaytra.ts"),
    "dbos/cli": join(dbosDir, "dist/src/cli/cli.js"),
  };
  const externalImports: ExternalImport[] = [...RUNTIME_LOADED_PACKAGES];
  const result = await build({
    absWorkingDir: rootDir,
    entryPoints,
    outdir: distDir,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node22",
    entryNames: "[dir]/[name]",
    chunkNames: "chunks/[name]-[hash]",
    sourcemap: true,
    sourcesContent: false,
    metafile: true,
    logLevel: "warning",
    banner: { js: REQUIRE_BANNER },
    plugins: [
      {
        name: "zaytra-dbos-entry",
        setup(build) {
          build.onLoad({ filter: /zaytra\/src\/dbos\.ts$/ }, () => ({
            contents: dbosEntrySource(),
            loader: "js",
            resolveDir: join(packageDir, "src"),
          }));
        },
      },
      resolvePlugin(externalImports),
    ],
  });
  assertSingleInstance(result.metafile);
  mkdirSync(join(packageDir, ".build"), { recursive: true });
  writeFileSync(join(packageDir, ".build", "metafile.json"), JSON.stringify(result.metafile));
  return { metafile: result.metafile, externalImports };
}

async function copyAssets(units: readonly ProjectUnit[]): Promise<string> {
  const graphqlDir = join(distDir, "graphql");
  copySharedSchema(graphqlDir);
  const built: BuiltUnit[] = [];
  for (const unit of units) {
    const assets = join(distDir, unitOutputDir(unit));
    await copyUnitAssets(unit, assets, true);
    copyServiceDeclaration(unit, assets, getProject());
    built.push({ unit, entry: join(distDir, `${unitEntryName(unit)}.js`), assets });
  }
  const manifestPath = join(distDir, PLATFORM_MANIFEST_FILE);
  writeJsonFile(manifestPath, await createPlatformManifest(built, distDir, graphqlDir));

  copyFileSync(join(rootDir, "LICENSE"), join(packageDir, "LICENSE"));

  // Platform specs and public documentation, written into customer projects by `zaytra specs sync`.
  packagePlatformSpecs(rootDir, join(packageDir, PACKAGE_SPECS_DIR));

  // Agent skills, written into customer projects by `zaytra skills sync`; checked before they ship.
  packagePlatformSkills(join(packageDir, "skills"), join(packageDir, PACKAGE_SKILLS_DIR));

  // R6: the bundled DBOS ships with its own license and code provenance.
  mkdirSync(join(distDir, "dbos"), { recursive: true });
  copyFileSync(join(dbosRoot, "LICENSE"), join(distDir, "dbos", "LICENSE"));
  copyFileSync(join(dbosRoot, "upstream.json"), join(distDir, "dbos", "source.json"));
  return manifestPath;
}

function syncDependencies(
  externalImports: readonly ExternalImport[],
  shellPackages: readonly string[],
): void {
  const manifestPath = join(packageDir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  const computed = withCliDependency(
    mergeShellDependencies(
      join(rootDir, "admin"),
      collectDependencies(rootDir, externalImports),
      // Next traces server imports only. Keep the public Admin SDK dependencies
      // available to TypeScript consumers of the published declarations.
      [
        ...new Set([
          ...shellPackages,
          "class-variance-authority",
          "clsx",
          "cmdk",
          "radix-ui",
          "react-day-picker",
          "react-icons",
          "sonner",
          "tailwind-merge",
        ]),
      ],
    ),
    manifest.version as string,
  );
  // Optional peers (`peerDependenciesMeta`) are needed only by the types of individual subpaths, for example
  // `eslint` for `zaytra/eslint`, and are not imported in the JS bundle; their ranges are maintained by hand.
  const declaredPeers = (manifest.peerDependencies ?? {}) as Record<string, string>;
  const optionalPeers = Object.keys(
    (manifest.peerDependenciesMeta ?? {}) as Record<string, { optional?: boolean }>,
  ).filter((name) => declaredPeers[name]);
  const peerDependencies = { ...computed.peerDependencies };
  for (const name of optionalPeers) {
    peerDependencies[name] ??= declaredPeers[name]!;
  }
  computed.peerDependencies = Object.fromEntries(
    Object.entries(peerDependencies).sort(([left], [right]) => left.localeCompare(right)),
  );
  const current = JSON.stringify({
    dependencies: manifest.dependencies ?? {},
    peerDependencies: manifest.peerDependencies ?? {},
  });
  if (current === JSON.stringify(computed)) {
    return;
  }
  if (!args.has("--write-dependencies")) {
    throw new Error(
      "packages/zaytra/package.json dependencies are out of date; run `yarn workspace zaytra build --write-dependencies`",
    );
  }
  manifest.dependencies = computed.dependencies;
  manifest.peerDependencies = computed.peerDependencies;
  writeJsonFile(manifestPath, manifest);
  console.log("Updated dependencies in packages/zaytra/package.json; run `yarn install`");
}

function assertPrerequisites(): void {
  const missing = [
    join(dbosDir, "dist/src/index.js"),
    join(dbosRoot, "drizzle-datasource/dist/index.js"),
    join(rootDir, "packages/service-runtime/dist/index.d.ts"),
    join(rootDir, "packages/service-config/dist/admin-shell.js"),
    join(rootDir, "admin/node_modules/next/package.json"),
  ].filter((file) => !existsSync(file));
  if (missing.length > 0) {
    throw new Error(
      `Build the monorepo and install admin first (yarn zaytra build, yarn --cwd admin install); missing:\n  - ${missing
        .map((file) => relative(rootDir, file))
        .join("\n  - ")}`,
    );
  }
}

async function main() {
  const startedAt = Date.now();
  assertPrerequisites();
  generateProjectServices();
  rmSync(distDir, { recursive: true, force: true });
  const units = platformUnits();
  console.log(`Bundling zaytra: ${units.map((unit) => unit.name).join(", ")}`);
  const { externalImports } = await bundle(units);
  await copyAssets(units);
  const shell = buildAdminShell(rootDir, distDir);
  await buildAdminSdk(rootDir, distDir);
  syncDependencies(externalImports, shell.runtimePackages);
  if (!args.has("--no-types")) {
    await buildDeclarations({ packageDir, rootDir, subpaths: NODE_SUBPATHS });
  }
  console.log(`✅ zaytra built in ${Date.now() - startedAt}ms`);
}

await main();
