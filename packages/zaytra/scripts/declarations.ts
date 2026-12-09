import { Extractor, ExtractorConfig, ExtractorLogLevel } from "@microsoft/api-extractor";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { listWorkspaces } from "./workspaces.js";

interface DeclarationOptions {
  readonly packageDir: string;
  readonly rootDir: string;
  readonly subpaths: readonly string[];
}

/** Shared declarations rollup; the subpath files `dist/<subpath>.d.ts` re-export from it. */
const SHARED_TYPES = "types/index";
const SHARED_REPORT = "zaytra";
const SUBPATHS_REPORT = "subpaths.api.md";

interface SubpathExport {
  /** Name in the subpath. */
  readonly name: string;
  /** Name in the shared rollup: equals `name` unless different subpaths export different things under it. */
  readonly sharedName: string;
  /** The JS subpath has no such export: type only (`export type`). */
  readonly typeOnly: boolean;
}

/**
 * Package declarations. All types are bundled into a single rollup `dist/types/index.d.ts` (api-extractor with
 * internal `@zaytra/*` and `@dbos-inc/*` in `bundledPackages`), and `dist/<subpath>.d.ts` only
 * re-export from it. This way every internal type has a single declaration: augmentation via
 * `zaytra/rbac` is visible to `zaytra/runtime` types, and the DBOS class from `zaytra/workflow` is compatible with
 * `zaytra/dbos`. An export missing from the JS subpath is declared `export type`.
 *
 * The `api/zaytra.api.md` (rollup) and `api/subpaths.api.md` (subpath contents) reports pin
 * the public API: a local build updates them, and in CI (`CI` set) a mismatch is an error.
 */
export async function buildDeclarations({
  packageDir,
  rootDir,
  subpaths,
}: DeclarationOptions): Promise<void> {
  const typesDir = join(packageDir, ".build", "types");
  const distDir = join(packageDir, "dist");
  rmSync(typesDir, { recursive: true, force: true });
  execFileSync(
    join(rootDir, "node_modules/.bin/tsc"),
    ["-p", join(packageDir, "tsconfig.types.json")],
    { cwd: packageDir, stdio: "inherit" },
  );

  const runtimeKeys = runtimeExports(distDir, subpaths);
  const exports = subpathExports(packageDir, typesDir, subpaths, runtimeKeys);
  const sharedEntry = join(typesDir, "_shared.d.ts");
  writeFileSync(sharedEntry, sharedEntrySource(exports));

  const localBuild = !process.env.CI;
  const failures: string[] = [];
  const result = extract({ packageDir, rootDir, entry: sharedEntry, localBuild });
  if (!result.succeeded) {
    failures.push(`declarations: ${result.errorCount} error(s)`);
  } else if (result.apiReportChanged && !localBuild) {
    failures.push(`public API changed, update api/${SHARED_REPORT}.api.md`);
  }

  for (const [subpath, names] of exports) {
    writeFileSync(join(distDir, `${subpath}.d.ts`), subpathSource(names));
  }
  const report = subpathsReport(exports);
  const reportPath = join(packageDir, "api", SUBPATHS_REPORT);
  const current = existsSync(reportPath) ? readFileSync(reportPath, "utf8") : "";
  if (current !== report) {
    if (localBuild) {
      writeFileSync(reportPath, report);
    } else {
      failures.push(`subpath exports changed, update api/${SUBPATHS_REPORT}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Declarations of zaytra failed:\n  - ${failures.join("\n  - ")}`);
  }
}

/** Names that the JS subpath actually exports. */
function runtimeExports(distDir: string, subpaths: readonly string[]): Map<string, Set<string>> {
  const script = `
    const result = {};
    for (const subpath of ${JSON.stringify(subpaths)}) {
      const url = new URL(subpath + ".js", ${JSON.stringify(pathToFileURL(`${distDir}/`).href)});
      result[subpath] = Object.keys(await import(url.href));
    }
    process.stdout.write(JSON.stringify(result));
  `;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 16 * 1024 * 1024,
  });
  const parsed = JSON.parse(output) as Record<string, string[]>;
  return new Map(Object.entries(parsed).map(([subpath, keys]) => [subpath, new Set(keys)]));
}

function subpathExports(
  packageDir: string,
  typesDir: string,
  subpaths: readonly string[],
  runtimeKeys: Map<string, Set<string>>,
): Map<string, SubpathExport[]> {
  const config = ts.getParsedCommandLineOfConfigFile(
    join(packageDir, "tsconfig.types.json"),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  const entries = subpaths.map((subpath) => join(typesDir, `${subpath}.d.ts`));
  const program = ts.createProgram(entries, { ...config!.options, noEmit: true });
  const checker = program.getTypeChecker();

  const symbolsBySubpath = subpaths.map((subpath, index) => {
    const source = program.getSourceFile(entries[index]!);
    if (!source) {
      throw new Error(`Cannot load ${entries[index]}`);
    }
    const module = checker.getSymbolAtLocation(source);
    if (!module) {
      throw new Error(`${entries[index]} is not a module`);
    }
    return checker.getExportsOfModule(module).map((symbol) => ({
      name: symbol.name,
      target: symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
    }));
  });

  // One name may denote different declarations in different subpaths (for example, `UserError`);
  // in the shared rollup such names get the suffix of the first subpath.
  const targetsByName = new Map<string, ts.Symbol[]>();
  for (const symbols of symbolsBySubpath) {
    for (const { name, target } of symbols) {
      const targets = targetsByName.get(name) ?? [];
      if (!targets.includes(target)) {
        targets.push(target);
      }
      targetsByName.set(name, targets);
    }
  }
  const sharedNames = new Map<ts.Symbol, string>();
  symbolsBySubpath.forEach((symbols, index) => {
    for (const { name, target } of symbols) {
      if (sharedNames.has(target)) {
        continue;
      }
      // `default` in the shared rollup is a regular named export.
      const unique = targetsByName.get(name)!.length === 1 && name !== "default";
      sharedNames.set(target, unique ? name : `${name}__${subpaths[index]!.replace(/-/g, "_")}`);
    }
  });

  return new Map(
    subpaths.map((subpath, index) => {
      const keys = runtimeKeys.get(subpath)!;
      return [
        subpath,
        symbolsBySubpath[index]!.map(({ name, target }) => ({
          name,
          sharedName: sharedNames.get(target)!,
          typeOnly: !keys.has(name),
        })).sort((left, right) => left.name.localeCompare(right.name)),
      ];
    }),
  );
}

/** Entry point of the shared rollup: each declaration once, from the first subpath where it exists. */
function sharedEntrySource(exports: Map<string, SubpathExport[]>): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const [subpath, names] of exports) {
    const specifiers = names
      .filter(({ sharedName }) => !seen.has(sharedName) && seen.add(sharedName))
      .map(({ name, sharedName }) => (name === sharedName ? name : `${name} as ${sharedName}`));
    if (specifiers.length > 0) {
      lines.push(`export { ${specifiers.join(", ")} } from "./${subpath}.js";`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function subpathSource(names: readonly SubpathExport[]): string {
  const specifier = ({ name, sharedName }: SubpathExport) =>
    name === sharedName ? name : `${sharedName} as ${name}`;
  const values = names.filter((entry) => !entry.typeOnly).map(specifier);
  const types = names.filter((entry) => entry.typeOnly).map(specifier);
  return [
    values.length > 0 ? `export { ${values.join(", ")} } from "./${SHARED_TYPES}.js";` : "",
    types.length > 0 ? `export type { ${types.join(", ")} } from "./${SHARED_TYPES}.js";` : "",
    values.length + types.length === 0 ? "export {};" : "",
  ]
    .filter(Boolean)
    .join("\n")
    .concat("\n");
}

function subpathsReport(exports: Map<string, SubpathExport[]>): string {
  const sections = [...exports].map(([subpath, names]) =>
    [
      `## zaytra/${subpath}`,
      "",
      "```ts",
      ...names.map(({ name, typeOnly }) => `${typeOnly ? "type " : ""}${name}`),
      "```",
    ].join("\n"),
  );
  return [
    "# Contents of the `zaytra` package subpaths",
    "",
    "Generated by `yarn workspace zaytra build`; `type` means a type-only export.",
    "",
    ...sections.flatMap((section) => [section, ""]),
  ].join("\n");
}

function extract({
  packageDir,
  rootDir,
  entry,
  localBuild,
}: {
  packageDir: string;
  rootDir: string;
  entry: string;
  localBuild: boolean;
}) {
  const reportDir = join(packageDir, "api");
  const reportTempDir = join(packageDir, ".build", "api");
  mkdirSync(reportDir, { recursive: true });
  mkdirSync(reportTempDir, { recursive: true });
  // Patterns in bundledPackages are compared with the package's dependencies, and internal packages are not there,
  // so the names are listed explicitly.
  const bundledPackages = [...listWorkspaces(rootDir).keys()].filter((name) =>
    /^@(zaytra|dbos-inc)\//.test(name),
  );
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder: packageDir,
      mainEntryPointFilePath: entry,
      bundledPackages,
      compiler: { tsconfigFilePath: join(packageDir, "tsconfig.types.json") },
      apiReport: {
        enabled: true,
        reportFileName: SHARED_REPORT,
        reportFolder: reportDir,
        reportTempFolder: reportTempDir,
      },
      docModel: { enabled: false },
      dtsRollup: {
        enabled: true,
        untrimmedFilePath: join(packageDir, "dist", `${SHARED_TYPES}.d.ts`),
      },
      tsdocMetadata: { enabled: false },
      messages: {
        compilerMessageReporting: { default: { logLevel: ExtractorLogLevel.Warning } },
        extractorMessageReporting: {
          default: { logLevel: ExtractorLogLevel.Warning },
          "ae-missing-release-tag": { logLevel: ExtractorLogLevel.None },
          "ae-forgotten-export": { logLevel: ExtractorLogLevel.None },
          "ae-internal-missing-underscore": { logLevel: ExtractorLogLevel.None },
          "ae-unresolved-link": { logLevel: ExtractorLogLevel.None },
          "ae-undocumented": { logLevel: ExtractorLogLevel.None },
        },
        tsdocMessageReporting: { default: { logLevel: ExtractorLogLevel.None } },
      },
    },
    configObjectFullPath: undefined,
    packageJsonFullPath: join(packageDir, "package.json"),
  });
  return Extractor.invoke(config, { localBuild, showVerboseMessages: false });
}
