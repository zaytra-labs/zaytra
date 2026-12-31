import { createRequire } from "node:module";
import type { Configuration } from "@rspack/core";
// The shared singleton list is the public API of `zaytra/admin`; the shell and the CLI take it from the contract,
// so the lists and versions do not diverge (`zaytra` depends on the exact CLI version it is built with).
import {
  ADMIN_LOCALES_MODULE,
  ADMIN_SHARED_MODULES,
  ADMIN_SHARED_VERSIONS,
  adminRemoteName,
} from "@zaytra/admin-contract";
import type { ResolvedAdminModule } from "./config.js";

export type AdminBuildMode = "production" | "development";

/**
 * Remote shared: shell instances, `singleton` and `import: false` — the remote carries no copies and fails
 * immediately if the shell did not provide the module (spike R8). The version range matches what the
 * shell declares (`^<installed version>`).
 */
export function adminSharedConfig(): Record<
  string,
  { singleton: true; import: false; requiredVersion: string }
> {
  return Object.fromEntries(
    ADMIN_SHARED_MODULES.map((module) => [
      module,
      {
        singleton: true,
        import: false,
        requiredVersion: `^${ADMIN_SHARED_VERSIONS[module]}`,
      },
    ]),
  );
}

export interface AdminRemoteConfigInput {
  readonly module: ResolvedAdminModule;
  readonly outputDir: string;
  /** Generated catalogs module; a module without `locales/` does not have it. */
  readonly localesEntry?: string;
  readonly mode: AdminBuildMode;
}

/**
 * Rspack config for an admin remote. The built-in ModuleFederationPlugin emits the manifest.
 * The remote uses `publicPath: "auto"` and `builtin:swc-loader` with
 * the automatic JSX runtime. In production the names of all files, including `remoteEntry`, contain
 * `[contenthash]`, and the manifest lists them all, so the SHA-256 of `mf-manifest.json` pins
 * the whole remote. In dev the names are stable: the manifest does not change on a code
 * edit, and the descriptor with its hash stays valid between rebuilds.
 */
export async function createAdminRemoteConfig(
  input: AdminRemoteConfigInput,
): Promise<Configuration> {
  // rspack and MF are loaded only by `zaytra admin` commands: the other CLI commands do not need the
  // native binding.
  const { container } = await import("@rspack/core");
  const { module, mode } = input;
  const name = adminRemoteName(module.owner, module.source.module);
  const production = mode === "production";
  const chunkName = production ? "[name].[contenthash:16]" : "[name]";
  const exposes: Record<string, string> = { ...module.exposes };
  if (input.localesEntry) {
    exposes[ADMIN_LOCALES_MODULE] = input.localesEntry;
  }
  return {
    mode,
    context: module.source.dir,
    entry: {},
    target: "web",
    devtool: production ? false : "cheap-module-source-map",
    output: {
      path: input.outputDir,
      publicPath: "auto",
      uniqueName: name,
      // In production, files of past builds are deleted by `pruneRemoteOutput` before the build, keeping one
      // previous generation: a tab opened before the rollout still loads its chunks.
      clean: !production,
      filename: `${chunkName}.js`,
      chunkFilename: `${chunkName}.js`,
      cssFilename: `${chunkName}.css`,
      cssChunkFilename: `${chunkName}.css`,
      assetModuleFilename: production
        ? "assets/[name].[contenthash:16][ext]"
        : "assets/[name][ext]",
    },
    resolve: {
      extensions: [".tsx", ".ts", ".jsx", ".js", ".mjs", ".json"],
      extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
    },
    module: {
      rules: [
        {
          test: /\.[cm]?[jt]sx?$/,
          exclude: /node_modules/,
          loader: "builtin:swc-loader",
          options: {
            jsc: {
              parser: { syntax: "typescript", tsx: true },
              transform: { react: { runtime: "automatic", development: !production } },
            },
          },
          type: "javascript/auto",
        },
        { test: /\.css$/, type: "css/auto" },
        { test: /\.(png|jpe?g|gif|svg|webp|woff2?)$/, type: "asset/resource" },
      ],
    },
    performance: { hints: false },
    // The MF warning about `publicPath: "auto"` is expected: the remote address is set by `manifestUrl`.
    infrastructureLogging: { level: "error" },
    plugins: [
      new container.ModuleFederationPlugin({
        // Resolve from the CLI even when the customer module lives outside its dependency tree.
        implementation: createRequire(import.meta.url).resolve("@module-federation/runtime-tools"),
        name,
        filename: `remoteEntry${production ? ".[contenthash:16]" : ""}.js`,
        exposes,
        shared: adminSharedConfig(),
        manifest: true,
      }),
    ],
  };
}
