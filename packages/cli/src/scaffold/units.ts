import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compositionSpecPath, compositionSpecSource, newSpecId } from "../specs/canonical.js";
import {
  ADMIN_DEPENDENCIES,
  APP_DEPENDENCIES,
  SERVICE_DEPENDENCIES,
  addDependencies,
  readPackageJson,
  writePackageJson,
  type UnitDependencies,
} from "./dependencies.js";
import { assertUnitName, unitVariables } from "./naming.js";
import { registerApp, registerService } from "./project-config.js";
import { renderTemplate, templatePath } from "./templates.js";

/** What the generator did: files relative to the project root and new `package.json` dependencies. */
export interface ScaffoldResult {
  readonly directory: string;
  readonly files: readonly string[];
  readonly addedDependencies: readonly string[];
  readonly notes: readonly string[];
}

/** Unit names that are already taken: by the platform from the `zaytra` package or by the project. */
export interface TakenNames {
  readonly services: ReadonlySet<string>;
  readonly apps: ReadonlySet<string>;
}

function updateDependencies(root: string, required: UnitDependencies): string[] {
  const manifest = readPackageJson(root);
  const added = addDependencies(manifest, required, root);
  if (added.length > 0) {
    writePackageJson(root, manifest);
  }
  return added;
}

/**
 * The initial composition spec of a new unit (`specs/AGENTS.md`: a new service or App gets its
 * composition spec in the same change). An existing spec is kept.
 */
function writeCompositionSpec(
  root: string,
  kind: "service" | "app",
  name: string,
  implementation: readonly string[],
): string[] {
  const path = compositionSpecPath(kind, name);
  const target = join(root, path);
  if (existsSync(target)) {
    return [];
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, compositionSpecSource(kind, name, newSpecId(root), implementation));
  return [path];
}

function assertFree(root: string, directory: string, taken: ReadonlySet<string>, name: string) {
  if (taken.has(name)) {
    throw new Error(
      `"${name}" is already used by the platform or the project; choose another name`,
    );
  }
  if (existsSync(join(root, directory))) {
    throw new Error(`${directory} already exists`);
  }
}

/** `services/<name>/`: `defineService`, Admin subgraph, DB schema and registration in `zaytra.yml`. */
export function scaffoldService(
  root: string,
  name: string,
  taken: TakenNames,
  options: { runtime?: string } = {},
): ScaffoldResult {
  assertUnitName("service", name);
  const directory = join("services", name);
  assertFree(root, directory, taken.services, name);
  const registration = registerService(root, name, {
    runtime: options.runtime,
    adminGraphql: true,
  });
  const files = renderTemplate(
    templatePath("units", "service"),
    join(root, directory),
    unitVariables(name),
  );
  const spec = writeCompositionSpec(root, "service", name, [`${directory}/src/service.ts`]);
  return {
    directory,
    files: [...files.map((file) => join(directory, file)), ...spec],
    addedDependencies: updateDependencies(root, SERVICE_DEPENDENCIES),
    notes: [
      `zaytra.yml: services.${name} (admin_graphql ${registration.port}) in runtime ${registration.runtime}`,
    ],
  };
}

/** `apps/<code>/`: the App manifest and lifecycle, enabling in `services.apps.applications`. */
export function scaffoldApp(root: string, code: string, taken: TakenNames): ScaffoldResult {
  assertUnitName("App", code);
  const directory = join("apps", code);
  assertFree(root, directory, taken.apps, code);
  registerApp(root, code);
  const files = renderTemplate(templatePath("units", "app"), join(root, directory), {
    ...unitVariables(code),
  });
  const spec = writeCompositionSpec(root, "app", code, [`${directory}/app.manifest.ts`]);
  return {
    directory,
    files: [...files.map((file) => join(directory, file)), ...spec],
    addedDependencies: updateDependencies(root, APP_DEPENDENCIES),
    notes: [`zaytra.yml: services.apps.applications.${code} enabled`],
  };
}

export type AdminOwner =
  | { readonly kind: "service"; readonly name: string }
  | { readonly kind: "app"; readonly name: string };

/**
 * A service admin module (`admin/<module>/`, `service` in `extension.ts`) or a project UI App
 * (`apps/<code>/admin/`, the module name is the App code).
 */
export function scaffoldAdmin(
  root: string,
  module: string,
  owner: AdminOwner,
  known: TakenNames,
): ScaffoldResult {
  assertUnitName("admin module", module);
  if (owner.kind === "service" && !known.services.has(owner.name)) {
    throw new Error(`Service "${owner.name}" is not found in the project or the platform`);
  }
  if (owner.kind === "app" && !existsSync(join(root, "apps", owner.name, "app.manifest.ts"))) {
    throw new Error(`App "${owner.name}" is not found in apps/; UI is added to project Apps only`);
  }
  const directory =
    owner.kind === "app" ? join("apps", owner.name, "admin") : join("admin", module);
  if (existsSync(join(root, directory))) {
    throw new Error(`${directory} already exists`);
  }
  const files = renderTemplate(templatePath("units", "admin"), join(root, directory), {
    ...unitVariables(module),
    ownerField: owner.kind === "service" ? `  service: "${owner.name}",\n` : "",
  });
  return {
    directory,
    files: files.map((file) => join(directory, file)),
    addedDependencies: updateDependencies(root, ADMIN_DEPENDENCIES),
    notes: [],
  };
}
