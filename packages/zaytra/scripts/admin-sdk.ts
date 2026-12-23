/**
 * `zaytra/admin` is the admin extensions SDK (ADR "Delivering Zaytra to clients", D17).
 *
 * The source lives in `admin/src/sdk/`: the shell uses it directly, and the package gets the browser ESM
 * `dist/admin.js` and declarations. Shared singletons (`ADMIN_SHARED_MODULES`) stay external: in a
 * remote the shell provides them, and in the client's module tests they are installed into its project.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ADMIN_SHARED_MODULES, sharedPackageName } from "@zaytra/admin-contract";

/** Packages that the SDK does not bundle: the shell's shared singletons and their subpaths. */
export function adminSdkExternals(): string[] {
  const packages = [
    ...new Set(
      ADMIN_SHARED_MODULES.filter((module) => module !== "zaytra/admin").map(sharedPackageName),
    ),
  ];
  return packages.flatMap((name) => [name, `${name}/*`]).sort();
}

export async function buildAdminSdk(rootDir: string, distDir: string): Promise<void> {
  const entry = join(rootDir, "admin/src/sdk/index.ts");
  const result = await build({
    entryPoints: [entry],
    outfile: join(distDir, "admin.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    external: adminSdkExternals(),
    tsconfig: join(rootDir, "admin/tsconfig.json"),
    // `"use client"` directives of SDK modules are not needed for the bundle.
    logOverride: { "module-level-directive": "silent" },
    metafile: true,
    logLevel: "warning",
  });

  // D17: the SDK does not pull in Next.js and internal shell modules.
  const forbidden = Object.keys(result.metafile.inputs).filter(
    (input) => input.includes("node_modules/next/") || /^admin\/src\/(?!sdk\/)/.test(input),
  );
  if (forbidden.length > 0) {
    throw new Error(`zaytra/admin bundles shell-only modules:\n  - ${forbidden.join("\n  - ")}`);
  }

  buildAdminSdkDeclarations(rootDir, distDir);
}

/**
 * SDK declarations: `tsc` from the monorepo root, because the SDK imports the contract from
 * `packages/admin-contract/src`. The tree is placed in `dist/admin-types/`, and `dist/admin.d.ts`
 * re-exports its entry.
 */
function buildAdminSdkDeclarations(rootDir: string, distDir: string): void {
  const buildDir = join(rootDir, "packages/zaytra/.build/admin-types");
  const tsconfig = join(rootDir, "packages/zaytra/.build/tsconfig.admin-types.json");
  rmSync(buildDir, { recursive: true, force: true });
  writeFileSync(
    tsconfig,
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          strict: true,
          skipLibCheck: true,
          esModuleInterop: true,
          declaration: true,
          emitDeclarationOnly: true,
          rootDir,
          outDir: buildDir,
          typeRoots: [join(rootDir, "admin/node_modules/@types")],
          types: [],
        },
        files: [join(rootDir, "admin/src/sdk/index.ts")],
      },
      null,
      2,
    ),
  );
  // React, Apollo and UI kit types are taken from `admin/node_modules`.
  execFileSync(join(rootDir, "admin/node_modules/.bin/tsc"), ["-p", tsconfig], {
    cwd: join(rootDir, "admin"),
    stdio: "inherit",
  });

  const target = join(distDir, "admin-types");
  cpSync(buildDir, target, { recursive: true });
  const index = join(target, "admin/src/sdk/index.d.ts");
  if (!existsSync(index)) {
    throw new Error("zaytra/admin declarations were not emitted");
  }
  const specifier = `./${relative(distDir, index).replace(/\.d\.ts$/, ".js")}`;
  writeFileSync(join(distDir, "admin.d.ts"), `export * from "${specifier}";\n`);
}
