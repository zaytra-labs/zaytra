import {
  ADMIN_SLOTS,
  type AdminSlotName,
  type AdminExtensionScope,
  type AdminExtensionSlot,
  adminExtensionKey,
  adminRemoteName,
  AdminUiContributionSchema,
  localAdminRemote,
  type AdminExtensionDefinition,
  type AdminExtensionDescriptor,
  type AdminExtensionIcon,
  type AdminExtensionOwner,
  type AdminRemote,
  type AdminUiContributionInput,
} from "@zaytra/admin-contract";

/** A user permission in the project that the extension requires. */
export interface AdminExtensionPermission {
  readonly resource: string;
  readonly action: string;
}

/**
 * A catalog extension: a descriptor without user or project data. The catalog is built once at
 * service start; the `adminExtensions` query only filters it.
 */
export interface AdminExtensionCatalogEntry extends Omit<
  AdminExtensionDescriptor,
  "scope" | "slots" | "installationId" | "grantedScopes"
> {
  readonly slots: readonly AdminExtensionDefinition["slots"][number][];
  readonly requiredPermissions: readonly AdminExtensionPermission[];
}

/** A unit from the platform and project registry: only the source matters. */
export interface AdminExtensionUnit {
  readonly origin: "platform" | "project";
}

/** A built module from `.zaytra/build/admin/extensions.json`. */
export interface BuiltAdminExtensionSource {
  readonly module: string;
  readonly owner: AdminExtensionOwner;
  readonly remote: { readonly manifestUrl: string; readonly contentHash: string };
  readonly locales: readonly string[];
  readonly extension: AdminExtensionDefinition;
}

/** An App of this deployment: code, version and description of the UI embedded in the shell. */
export interface AdminExtensionAppSource {
  readonly code: string;
  readonly version: string;
  readonly icon?: AdminExtensionIcon;
  /** The `admin` field of the App manifest. */
  readonly admin?: AdminExtensionDefinition;
}

export interface AdminExtensionSources {
  /** `collectContributions("adminUi")`. */
  readonly contributions: readonly {
    readonly service: string;
    readonly value: readonly AdminUiContributionInput[];
  }[];
  /** Enabled Apps of the deployment. */
  readonly apps: readonly AdminExtensionAppSource[];
  readonly built: readonly BuiltAdminExtensionSource[];
  /** Services and Apps of the unit registry (`platform.json` and `project.json`). */
  readonly units: {
    readonly services: ReadonlyMap<string, AdminExtensionUnit>;
    readonly apps: ReadonlyMap<string, AdminExtensionUnit>;
  };
  /** Services with a loaded declaration, that is, configured in the deployment. */
  readonly configuredServices: ReadonlySet<string>;
  /** Permission check against the RBAC catalog: an unknown permission is a startup error. */
  readonly ownsCapability?: (service: string, capability: string) => boolean;
  readonly isKnownPermission: (permission: AdminExtensionPermission) => boolean;
  readonly warn: (message: string) => void;
}

/** Length of the `contentHash` prefix that marks the version of a built service module. */
const SERVICE_VERSION_HASH_LENGTH = 12;
/** Version of a service module embedded in the shell: it changes only together with the shell. */
export const LOCAL_SERVICE_EXTENSION_VERSION = "local";

function compareKeys(left: { key: string }, right: { key: string }): number {
  if (left.key === right.key) {
    return 0;
  }
  return left.key < right.key ? -1 : 1;
}

function entry(input: {
  owner: AdminExtensionOwner;
  module: string;
  remote: AdminRemote;
  version: string;
  definition: AdminExtensionDefinition;
  /** Message catalog languages of the remote; modules without a built remote have none. */
  locales?: readonly string[];
  fallbackIcon?: AdminExtensionIcon;
}): AdminExtensionCatalogEntry {
  const { definition } = input;
  return Object.freeze({
    key: adminExtensionKey(input.owner, input.module),
    owner: Object.freeze({ ...input.owner }),
    module: input.module,
    displayName: definition.displayName,
    description: definition.description,
    icon: definition.icon ?? input.fallbackIcon ?? null,
    version: input.version,
    sdkVersionRange: definition.sdkVersionRange,
    remote: Object.freeze({ ...input.remote }),
    locales: Object.freeze([...(input.locales ?? [])]),
    page: definition.page
      ? Object.freeze({
          module: definition.page.module,
          defaultPath: definition.page.defaultPath ?? null,
        })
      : null,
    navigation: Object.freeze(definition.navigation.map((item) => Object.freeze({ ...item }))),
    modals: Object.freeze(definition.modals.map((modal) => Object.freeze({ ...modal }))),
    slots: Object.freeze(definition.slots.map((slot) => Object.freeze({ ...slot }))),
    requiredPermissions: Object.freeze(
      definition.requiredPermissions.map((permission) => Object.freeze({ ...permission })),
    ),
  });
}

function builtRemote(source: BuiltAdminExtensionSource): AdminRemote {
  return {
    name: adminRemoteName(source.owner, source.module),
    manifestUrl: source.remote.manifestUrl,
    contentHash: source.remote.contentHash,
  };
}

/**
 * Catalog of the deployment's admin extensions. Sources and rules:
 *
 * - `extensions.json` (modules `admin/<module>/` and `apps/<code>/admin/` of the project): the
 *   owner must be in the unit registry, otherwise it is a startup error; an owner not enabled in
 *   the deployment is skipped;
 * - `contributions.adminUi` of services and the `admin` field of the App manifest: an entry without
 *   a built remote is embedded in the shell (`local:`) and is allowed only for a platform unit; for
 *   a project unit it is skipped with a warning;
 * - the same module in two sources, or a service module name equal to an App code, is a startup
 *   error.
 *
 * Descriptions are validated by the contract: an unknown slot, a repeated id or an unknown RBAC
 * permission do not reach the shell.
 */
export function buildAdminExtensionCatalog(
  sources: AdminExtensionSources,
): readonly AdminExtensionCatalogEntry[] {
  const entries = new Map<string, AdminExtensionCatalogEntry>();
  const origins = new Map<string, string>();
  // The module name is a page URL segment and the name of the `local:` remote, so it is unique
  // among service modules and App codes.
  const add = (value: AdminExtensionCatalogEntry, origin: string) => {
    const existing = origins.get(value.module);
    if (existing) {
      throw new Error(
        `Admin module "${value.module}" is defined both by ${existing} and by ${origin}; keep one definition`,
      );
    }
    for (const slot of value.slots) {
      const scope = ADMIN_SLOTS[slot.slot as AdminSlotName]?.scope;
      if (!scope || (value.owner.kind === "app" && scope !== "project")) {
        throw Error(`Invalid scope for ${value.key}: ${slot.slot}`);
      }
      for (const capability of slot.requiredCapabilities ?? []) {
        if (!sources.ownsCapability?.(value.owner.code, capability)) {
          throw Error(`Unknown operator capability ${capability} for ${value.key}`);
        }
      }
    }
    for (const permission of [
      ...value.requiredPermissions,
      ...value.slots.flatMap((s) => s.requiredPermissions ?? []),
    ]) {
      if (!sources.isKnownPermission(permission)) {
        throw new Error(
          `Admin extension "${value.key}" (${origin}) requires unknown RBAC permission ${permission.resource}:${permission.action}`,
        );
      }
    }
    origins.set(value.module, origin);
    entries.set(value.key, value);
  };
  const apps = new Map(sources.apps.map((app) => [app.code, app]));

  for (const source of sources.built) {
    const origin = `.zaytra/build/admin/extensions.json (${source.owner.kind} ${source.owner.code})`;
    if (source.owner.kind === "service") {
      if (!sources.units.services.has(source.owner.code)) {
        throw new Error(
          `Admin module "${source.module}" belongs to service "${source.owner.code}", which is not registered in the platform or project manifest`,
        );
      }
      if (!sources.configuredServices.has(source.owner.code)) {
        sources.warn(
          `Admin module "${source.module}" is skipped: service "${source.owner.code}" is not configured`,
        );
        continue;
      }
      add(
        entry({
          owner: source.owner,
          module: source.module,
          remote: builtRemote(source),
          locales: source.locales,
          version: source.remote.contentHash.slice(0, SERVICE_VERSION_HASH_LENGTH),
          definition: source.extension,
        }),
        origin,
      );
      continue;
    }
    if (!sources.units.apps.has(source.owner.code)) {
      throw new Error(
        `Admin module of App "${source.owner.code}" is built, but the App is not registered in the platform or project manifest`,
      );
    }
    const app = apps.get(source.owner.code);
    if (!app) {
      sources.warn(
        `Admin module of App "${source.owner.code}" is skipped: the App is not enabled in services.apps.applications`,
      );
      continue;
    }
    add(
      entry({
        owner: source.owner,
        module: source.module,
        remote: builtRemote(source),
        locales: source.locales,
        version: app.version,
        definition: source.extension,
        fallbackIcon: app.icon,
      }),
      origin,
    );
  }

  for (const { service, value } of sources.contributions) {
    value.forEach((input, index) => {
      const parsed = AdminUiContributionSchema.safeParse(input);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
          .join("; ");
        throw new Error(
          `Invalid contributions.adminUi[${index}] of service "${service}": ${issues}`,
        );
      }
      const contribution = parsed.data;
      const owner = { kind: "service", code: service } as const;
      const origin = `contributions.adminUi of service "${service}"`;
      if (!contribution.remote && sources.units.services.get(service)?.origin !== "platform") {
        sources.warn(
          `Admin module "${contribution.module}" of service "${service}" is skipped: only platform services may embed UI into the shell; build it with "zaytra admin build"`,
        );
        return;
      }
      add(
        entry({
          owner,
          module: contribution.module,
          remote: contribution.remote
            ? {
                name: adminRemoteName(owner, contribution.module),
                ...contribution.remote,
              }
            : localAdminRemote(owner, contribution.module),
          version: contribution.remote
            ? contribution.remote.contentHash.slice(0, SERVICE_VERSION_HASH_LENGTH)
            : LOCAL_SERVICE_EXTENSION_VERSION,
          definition: contribution.extension,
        }),
        origin,
      );
    });
  }

  for (const app of sources.apps) {
    if (!app.admin) {
      continue;
    }
    const built = origins.get(app.code);
    if (built) {
      // An App has one UI source: both the manifest `admin` field and a built module is an error
      // for a project App too, not only for a platform App.
      throw new Error(
        `Admin module "${app.code}" is defined both by ${built} and by the manifest of App "${app.code}"; keep one definition`,
      );
    }
    if (sources.units.apps.get(app.code)?.origin !== "platform") {
      sources.warn(
        `Admin UI of App "${app.code}" from its manifest is skipped: only platform Apps may embed UI into the shell; build apps/${app.code}/admin with "zaytra admin build"`,
      );
      continue;
    }
    add(
      entry({
        owner: { kind: "app", code: app.code },
        module: app.code,
        remote: localAdminRemote({ kind: "app", code: app.code }, app.code),
        version: app.version,
        definition: app.admin,
        fallbackIcon: app.icon,
      }),
      `the manifest of App "${app.code}"`,
    );
  }

  return Object.freeze([...entries.values()].sort(compareKeys));
}

/** App installation in the current project. */
export interface AdminExtensionInstallation {
  readonly id: string;
  readonly status: string;
  readonly installedVersion: string | null;
  readonly grantedScopes: readonly string[];
}

/** Access of the current user in the current project. */
export interface AdminExtensionAccess {
  readonly scope?: AdminExtensionScope;
  readonly isOwner?: boolean;
  readonly capabilities?: readonly string[];
  authorize(permission: AdminExtensionPermission): Promise<boolean>;
  /** A non-deleted App installation in the current project. */
  installation(appCode: string): Promise<AdminExtensionInstallation | null>;
}

/**
 * Descriptors available to the current user in the current project: for each extension all
 * `requiredPermissions` are checked, for an App also an active installation; scopes and version are
 * taken from it.
 */
export async function resolveAdminExtensions(
  catalog: readonly AdminExtensionCatalogEntry[],
  access: AdminExtensionAccess,
): Promise<AdminExtensionDescriptor[]> {
  const scope = access.scope ?? "project";
  const decisions = new Map<string, Promise<boolean>>();
  const allowed = (permission: AdminExtensionPermission) => {
    const key = `${permission.resource}:${permission.action}`;
    let decision = decisions.get(key);
    if (!decision) {
      decision = access.authorize(permission);
      decisions.set(key, decision);
    }
    return decision;
  };

  const resolved = await Promise.all(
    catalog.map(async (value): Promise<AdminExtensionDescriptor | null> => {
      const { requiredPermissions, slots, ...descriptor } = value;
      if (scope !== "project" && value.owner.kind !== "service") {
        return null;
      }
      const visible: AdminExtensionSlot[] = [];
      for (const slot of slots) {
        if (ADMIN_SLOTS[slot.slot as AdminSlotName]?.scope !== scope) {
          continue;
        }
        const {
          ownerOnly,
          requiredPermissions: permissions,
          requiredCapabilities,
          ...publicSlot
        } = slot;
        if (
          scope === "operator" &&
          (!requiredCapabilities?.length ||
            !requiredCapabilities.every((capability) => access.capabilities?.includes(capability)))
        ) {
          continue;
        }
        if (
          scope === "organization" &&
          ((!ownerOnly && !permissions?.length) ||
            (ownerOnly && !access.isOwner) ||
            (await Promise.all((permissions ?? []).map(allowed))).includes(false))
        ) {
          continue;
        }
        visible.push(publicSlot);
      }
      if (scope !== "project") {
        if (!visible.length) {
          return null;
        }
        return {
          ...descriptor,
          scope,
          slots: visible,
          installationId: null,
          grantedScopes: [],
          navigation: [],
          page: null,
          modals: [],
        };
      }
      if (!visible.length && slots.length && !descriptor.page && !descriptor.modals.length) {
        return null;
      }
      const installation =
        value.owner.kind === "app" ? await access.installation(value.owner.code) : null;
      if (value.owner.kind === "app" && installation?.status !== "ACTIVE") {
        return null;
      }
      if ((await Promise.all(requiredPermissions.map(allowed))).includes(false)) {
        return null;
      }
      return {
        ...descriptor,
        scope,
        slots: visible,
        installationId: installation?.id ?? null,
        version: installation?.installedVersion ?? value.version,
        grantedScopes: installation ? [...installation.grantedScopes].sort() : [],
      };
    }),
  );
  return resolved.filter((descriptor) => descriptor !== null);
}
