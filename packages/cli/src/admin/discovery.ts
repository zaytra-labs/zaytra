import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_EXTENSION_CODE_PATTERN } from "@zaytra/admin-contract";
import { ADMIN_MODULE_CONFIG_FILE, ADMIN_MODULES_DIR, APP_ADMIN_DIR } from "./conventions.js";

/** A project admin module found before its `extension.ts` is loaded. */
export interface AdminModuleSource {
  /** Module name: the `admin/<module>/` directory or the App code. */
  readonly module: string;
  /** `service` — `admin/<module>/`, the owner is set by `extension.ts`; `app` — `apps/<code>/admin/`. */
  readonly kind: "service" | "app";
  /** App code for `kind: "app"`. */
  readonly app?: string;
  /** Module directory: `exposes`, `locales/` and `*.graphql` are resolved from it. */
  readonly dir: string;
  readonly configFile: string;
}

export interface AdminDiscoveryOptions {
  readonly root: string;
  /**
   * Framework monorepo: `admin/` at the root is the shell itself (`admin-next-shell`), not client
   * modules, so it is not scanned. Platform UI Apps are built into the shell (`local:`).
   */
  readonly framework: boolean;
}

function subdirectories(parent: string): string[] {
  if (!existsSync(parent)) {
    return [];
  }
  return readdirSync(parent, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

function assertModuleName(name: string, path: string): void {
  if (!ADMIN_EXTENSION_CODE_PATTERN.test(name)) {
    throw new Error(`Admin module directory ${path} must be named in kebab-case`);
  }
}

/**
 * Project admin modules by the fixed structure: the `admin/<module>/` and `apps/<code>/admin/` directories
 * with `extension.ts`. A directory without `extension.ts` is not considered a module.
 */
export function discoverAdminModules(options: AdminDiscoveryOptions): AdminModuleSource[] {
  const modules: AdminModuleSource[] = [];
  if (!options.framework) {
    const parent = join(options.root, ADMIN_MODULES_DIR);
    for (const name of subdirectories(parent)) {
      const dir = join(parent, name);
      const configFile = join(dir, ADMIN_MODULE_CONFIG_FILE);
      if (!existsSync(configFile)) {
        continue;
      }
      assertModuleName(name, dir);
      modules.push({ module: name, kind: "service", dir, configFile });
    }
  }
  const apps = join(options.root, "apps");
  for (const code of subdirectories(apps)) {
    const dir = join(apps, code, APP_ADMIN_DIR);
    const configFile = join(dir, ADMIN_MODULE_CONFIG_FILE);
    if (!existsSync(configFile)) {
      continue;
    }
    assertModuleName(code, join(apps, code));
    modules.push({ module: code, kind: "app", app: code, dir, configFile });
  }
  const seen = new Map<string, AdminModuleSource>();
  for (const source of modules) {
    const existing = seen.get(source.module);
    if (existing) {
      throw new Error(
        `Admin module "${source.module}" is defined twice: ${existing.dir} and ${source.dir}; module names are unique across admin/ and apps/`,
      );
    }
    seen.set(source.module, source);
  }
  return modules;
}
