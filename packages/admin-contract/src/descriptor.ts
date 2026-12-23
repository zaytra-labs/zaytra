/**
 * The dependency-free part of the contract: versions, slots, descriptor and the `sdkVersionRange` check.
 * The shell's browser code imports it too, so there is no Zod here.
 */

/** Admin SDK contract version. The major changes on an incompatible change to the contract or the SDK. */
export const ADMIN_SDK_VERSION = "4.0.0";

/** Default SDK version range for a module built with the current version. */
export const DEFAULT_SDK_VERSION_RANGE = `^${ADMIN_SDK_VERSION.split(".")[0]}.0.0`;

/** App code, admin module name, service and navigation domain: kebab-case. */
export const ADMIN_EXTENSION_CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Name of a remote's exposed module: `./page`, `./modals/create`. */
export const EXPOSED_MODULE_PATTERN = /^\.\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

export type AdminExtensionScope = "project" | "organization" | "operator";

export interface AdminSlotDeclaration {
  readonly scope: AdminExtensionScope;
  /** Embedding point with a title (tab): a slot descriptor must set `label`. */
  readonly label: boolean;
  /** The slot belongs to a single provider and requires `providerCodes`. */
  readonly provider: boolean;
}

/** Slots declared by the shell. */
export const TENANT_SLOTS = {
  /** A tab on the project settings page. */
  "project.settings.tabs": { scope: "project", label: true, provider: false },
  /** A card at the end of the "General" tab of the project settings page. */
  "project.settings.sections": { scope: "project", label: false, provider: false },
  "workspace.organization.sections": { scope: "organization", label: false, provider: false },
  "workspace.organization.tabs": { scope: "organization", label: true, provider: false },
} as const satisfies Record<string, AdminSlotDeclaration>;

/** The service catalog also describes placements returned by the operator API. */
export const ADMIN_SLOTS = {
  ...TENANT_SLOTS,
  "platform.navigation": { scope: "operator", label: true, provider: false },
  "platform.organization.sections": { scope: "operator", label: false, provider: false },
  "platform.organization.tabs": { scope: "operator", label: true, provider: false },
  "platform.overview.widgets": { scope: "operator", label: false, provider: false },
} as const satisfies Record<string, AdminSlotDeclaration>;

export type AdminSlotName = keyof typeof ADMIN_SLOTS;

export const ADMIN_SLOT_NAMES = Object.keys(ADMIN_SLOTS) as AdminSlotName[];

/**
 * Shell navigation domains in the project sidebar: `system` is the "System" group. Any other
 * kebab-case domain becomes its own sidebar group named after the domain.
 */
export const ADMIN_NAVIGATION_DOMAINS = ["system"] as const;

/** Extension owner: a service (module `admin/<module>/`) or an App. */
export interface AdminExtensionOwner {
  readonly kind: "service" | "app";
  readonly code: string;
}

/** Module remote. `local:<code>` means the module is built into the shell (built-in platform Apps). */
export interface AdminRemote {
  readonly name: string;
  readonly manifestUrl: string;
  readonly contentHash: string;
}

export interface AdminExtensionIcon {
  readonly url: string;
  readonly alt: string;
}

export interface AdminExtensionNavigation {
  readonly id: string;
  readonly label: string;
  /** Path inside the extension page; an empty string is the page root. */
  readonly path: string;
  readonly order: number;
  readonly domain: string;
}

export interface AdminExtensionModal {
  readonly id: string;
  readonly module: string;
  readonly requiredScopes: readonly string[];
}

export interface AdminExtensionSlot {
  readonly id: string;
  readonly slot: string;
  readonly module: string;
  readonly label?: string;
  readonly order: number;
  readonly requiredScopes: readonly string[];
  readonly providerCodes: readonly string[];
}

export interface AdminExtensionPage {
  readonly module: string;
  readonly defaultPath: string | null;
}

/**
 * Extension descriptor received by the shell: the module description, its remote, and what is available
 * to the current user on one verified surface.
 */
export interface AdminExtensionDescriptor {
  readonly scope: AdminExtensionScope;
  /** Unique key: `service:<module>` or `app:<code>`. */
  readonly key: string;
  readonly owner: AdminExtensionOwner;
  /** Module name; for an App it matches the App code. URL segment of the extension page. */
  readonly module: string;
  /** App installation in the project; service extensions have none. */
  readonly installationId: string | null;
  readonly displayName: string;
  readonly description: string;
  readonly icon: AdminExtensionIcon | null;
  readonly version: string;
  readonly sdkVersionRange: string;
  readonly remote: AdminRemote;
  readonly page: AdminExtensionPage | null;
  readonly navigation: readonly AdminExtensionNavigation[];
  readonly modals: readonly AdminExtensionModal[];
  readonly slots: readonly AdminExtensionSlot[];
  /** Scopes granted to the App installation; empty for service extensions. */
  readonly grantedScopes: readonly string[];
  /**
   * Languages of the module's message catalogs (`<module>/locales/<lang>.json`). The remote provides them via the exposed
   * module `ADMIN_LOCALES_MODULE`; for modules built into the shell the catalogs are in the shell and the list is empty.
   */
  readonly locales: readonly string[];
}

/** Exposed remote module with message catalogs: `default` is `(locale) => Promise<messages>`. */
export const ADMIN_LOCALES_MODULE = "./__zaytra_locales";

/** Admin module description as written by its author (`extension.ts`, App manifest). */
export interface AdminExtensionDefinitionInput {
  displayName: string;
  description?: string;
  icon?: AdminExtensionIcon;
  /** Defaults to `DEFAULT_SDK_VERSION_RANGE`. */
  sdkVersionRange?: string;
  page?: { module: string; defaultPath?: string };
  navigation?: Array<{
    id: string;
    label: string;
    path?: string;
    order?: number;
    /** `system` by default. */
    domain?: string;
  }>;
  modals?: Array<{ id: string; module: string; requiredScopes?: string[] }>;
  slots?: Array<{
    id: string;
    slot: AdminSlotName;
    module: string;
    label?: string;
    order?: number;
    requiredScopes?: string[];
    providerCodes?: string[];
    /** Workspace slots require ownership or explicit organization permissions. */
    ownerOnly?: boolean;
    requiredPermissions?: Array<{ resource: string; action: string }>;
    /** Operator slots require capabilities declared by the owning service. */
    requiredCapabilities?: string[];
  }>;
  /** Register the two fixed payment-only actions of the configured billing service. */
  billingRecovery?: { balance: "recoveryBalance"; payment: "recoveryPayment" };
  /** User permissions in the project (RBAC) without which the extension is not shown to them. */
  requiredPermissions?: Array<{ resource: string; action: string }>;
}

/** `extension.ts` of an admin module. */
export interface AdminModuleConfigInput {
  /** Project service that owns the `admin/<module>/` module. Not set for a UI App. */
  service?: string;
  /** Exposed remote modules: `"./page": "./src/page.tsx"`, paths relative to the module directory. */
  exposes: Record<string, string>;
  extension: AdminExtensionDefinitionInput;
}

/** Typed `extension.ts`: checks the shape at compile time and does not change the value. */
export function defineAdminModule(config: AdminModuleConfigInput): AdminModuleConfigInput {
  return config;
}

export const LOCAL_REMOTE_PREFIX = "local:";

/**
 * Remote of a module built into the shell: a built-in App or a platform service UI. The module name
 * is unique among all extensions, so `local:<module>` is unambiguous.
 */
export function localAdminRemote(owner: AdminExtensionOwner, module: string): AdminRemote {
  return {
    name: adminRemoteName(owner, module),
    manifestUrl: `${LOCAL_REMOTE_PREFIX}${module}`,
    contentHash: "local",
  };
}

export function adminExtensionKey(owner: AdminExtensionOwner, module: string): string {
  return owner.kind === "app" ? `app:${owner.code}` : `service:${module}`;
}

/** MF remote name of a module: a valid JS identifier, unique within the project. */
export function adminRemoteName(owner: AdminExtensionOwner, module: string): string {
  return `zaytra_${owner.kind}_${module.replace(/-/g, "_")}`;
}

/** Path at which the admin ingress serves built modules (D12). */
export const ADMIN_MODULES_PUBLIC_PATH = "/_zaytra/admin/modules";

/** `contentHash` format of a built remote: SHA-256 of `mf-manifest.json` in hex. */
export const CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Checks `sdkVersionRange` against the shell's SDK version: `x.y.z`, `^x.y.z`, `~x.y.z`
 * and `>=x.y.z <x.y.z` are supported. Full semver is not needed: the CLI writes the default range.
 */
export function satisfiesSdkVersion(range: string, version: string = ADMIN_SDK_VERSION): boolean {
  const parse = (value: string) => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
  };
  const compare = (left: number[], right: number[]) =>
    left[0]! - right[0]! || left[1]! - right[1]! || left[2]! - right[2]!;
  const current = parse(version);
  if (!current) {
    return false;
  }
  const trimmed = range.trim();
  const bounds = /^>=\s*(\S+)\s+<\s*(\S+)$/.exec(trimmed);
  if (bounds) {
    const lower = parse(bounds[1]!);
    const upper = parse(bounds[2]!);
    return Boolean(lower && upper && compare(current, lower) >= 0 && compare(current, upper) < 0);
  }
  const operator = trimmed[0] === "^" || trimmed[0] === "~" ? trimmed[0] : "";
  const base = parse(operator ? trimmed.slice(1) : trimmed);
  if (!base) {
    return false;
  }
  if (!operator) {
    return compare(current, base) === 0;
  }
  if (compare(current, base) < 0) {
    return false;
  }
  if (operator === "~") {
    return current[0] === base[0] && current[1] === base[1];
  }
  // `^0.y.z` pins the minor, as in semver.
  return base[0] === 0 ? current[0] === 0 && current[1] === base[1] : current[0] === base[0];
}
