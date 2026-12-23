import { existsSync, mkdirSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import * as descriptor from "@zaytra/admin-contract/descriptor";
import {
  AdminModuleConfigSchema,
  AdminUiContributionSchema,
  type AdminExtensionOwner,
  type AdminModuleConfig,
} from "@zaytra/admin-contract";
import type { AdminModuleSource } from "./discovery.js";

/** SDK specifiers that `extension.ts` may import for `defineAdminModule`. */
const SDK_SPECIFIERS = new Set([
  "zaytra/admin",
  "@zaytra/admin-contract",
  "@zaytra/admin-contract/descriptor",
]);

/**
 * Node replacement of the SDK for `extension.ts`. The real `zaytra/admin` is a browser bundle with React and
 * the UI kit; the module config only needs `defineAdminModule` and the contract constants from it.
 */
function sdkStubSource(): string {
  const lines = ["export function defineAdminModule(config) { return config; }"];
  for (const [name, value] of Object.entries(descriptor)) {
    if (name === "defineAdminModule" || typeof value === "function") {
      continue;
    }
    if (value instanceof RegExp) {
      lines.push(`export const ${name} = ${value.toString()};`);
    } else if (value !== undefined) {
      lines.push(`export const ${name} = ${JSON.stringify(value)};`);
    }
  }
  return lines.join("\n");
}

const sdkStubPlugin: Plugin = {
  name: "zaytra-admin-sdk-stub",
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, (args) =>
      SDK_SPECIFIERS.has(args.path)
        ? { path: args.path, namespace: "zaytra-admin-sdk" }
        : undefined,
    );
    builder.onLoad({ filter: /.*/, namespace: "zaytra-admin-sdk" }, () => ({
      contents: sdkStubSource(),
      loader: "js",
    }));
  },
};

function formatIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .map((issue) => `${issue.path.map(String).join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
}

/**
 * Value of `extension.ts`: the source is built by esbuild into a temporary ESM next to the module's
 * service directory (third-party imports stay external and resolve from the project root) and imported.
 * The export is `export default defineAdminModule({...})`.
 */
export async function importAdminModuleConfig(
  configFile: string,
  workDir: string,
): Promise<unknown> {
  mkdirSync(workDir, { recursive: true });
  const outfile = join(workDir, `extension.${process.pid}.${Date.now()}.mjs`);
  try {
    await build({
      entryPoints: [configFile],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      packages: "external",
      logLevel: "silent",
      plugins: [sdkStubPlugin],
    });
    const module = (await import(pathToFileURL(outfile).href)) as { default?: unknown };
    if (module.default === undefined) {
      throw new Error(
        `${configFile} must export the module config: export default defineAdminModule({...})`,
      );
    }
    return module.default;
  } finally {
    rmSync(outfile, { force: true });
  }
}

/** Validated admin module: owner, description and absolute paths of exposed modules. */
export interface ResolvedAdminModule {
  readonly source: AdminModuleSource;
  readonly owner: AdminExtensionOwner;
  readonly config: AdminModuleConfig;
  /** `exposes` with absolute paths. */
  readonly exposes: Readonly<Record<string, string>>;
}

/**
 * Validates `extension.ts` against `AdminModuleConfigSchema` and the structure conventions: an
 * `admin/<module>/` module must name an owner service, a UI App must not; exposed files exist inside the module directory.
 */
export function resolveAdminModule(source: AdminModuleSource, value: unknown): ResolvedAdminModule {
  const parsed = AdminModuleConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Invalid admin module config ${source.configFile}: ${formatIssues(parsed.error)}`,
    );
  }
  const config = parsed.data;
  let owner: AdminExtensionOwner;
  if (source.kind === "app") {
    if (config.service) {
      throw new Error(
        `${source.configFile}: App admin UI belongs to App "${source.app}"; remove the service field`,
      );
    }
    owner = { kind: "app", code: source.app ?? source.module };
  } else {
    if (!config.service) {
      throw new Error(
        `${source.configFile}: admin/${source.module}/ must name its owner service in the service field`,
      );
    }
    owner = { kind: "service", code: config.service };
    // Service module rules (without `requiredScopes`) are the same as for `contributions.adminUi`.
    const service = AdminUiContributionSchema.safeParse({
      module: source.module,
      extension: config.extension,
    });
    if (!service.success) {
      throw new Error(
        `Invalid admin module config ${source.configFile}: ${formatIssues(service.error)}`,
      );
    }
  }
  const exposes: Record<string, string> = {};
  for (const [name, path] of Object.entries(config.exposes)) {
    const file = resolve(source.dir, path);
    const inside = relative(source.dir, file);
    if (isAbsolute(path) || inside.startsWith("..")) {
      throw new Error(`${source.configFile}: exposed module ${name} must be inside ${source.dir}`);
    }
    if (!existsSync(file)) {
      throw new Error(
        `${source.configFile}: exposed module ${name} points to missing file ${path}`,
      );
    }
    exposes[name] = file;
  }
  return { source, owner, config, exposes };
}

export async function loadAdminModule(
  source: AdminModuleSource,
  workDir: string,
): Promise<ResolvedAdminModule> {
  return resolveAdminModule(source, await importAdminModuleConfig(source.configFile, workDir));
}
