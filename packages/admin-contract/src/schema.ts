/** Zod schemas of the contract: validation of `extension.ts` in the CLI and of module descriptions in the backend. */
import { z } from "zod";
import {
  ADMIN_EXTENSION_CODE_PATTERN,
  ADMIN_SLOT_NAMES,
  ADMIN_SLOTS,
  CONTENT_HASH_PATTERN,
  DEFAULT_SDK_VERSION_RANGE,
  EXPOSED_MODULE_PATTERN,
  LOCAL_REMOTE_PREFIX,
  type AdminExtensionDefinitionInput,
  type AdminModuleConfigInput,
  type AdminSlotDeclaration,
} from "./descriptor.js";

const CodeSchema = z.string().regex(ADMIN_EXTENSION_CODE_PATTERN, "Expected a kebab-case name");

const ExposedModuleSchema = z
  .string()
  .regex(EXPOSED_MODULE_PATTERN, "Module must look like ./name");

const IconSchema = z.object({ url: z.string().min(1), alt: z.string().min(1) }).strict();

const NavigationSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    path: z.string().default(""),
    order: z.number().int().default(100),
    domain: CodeSchema.default("system"),
  })
  .strict();

const ModalSchema = z
  .object({
    id: z.string().min(1),
    module: ExposedModuleSchema,
    requiredScopes: z.array(z.string().min(1)).default([]),
  })
  .strict();

const PermissionSchema = z
  .object({ resource: z.string().min(1), action: z.string().min(1) })
  .strict();

const SlotSchema = z
  .object({
    id: z.string().min(1),
    slot: z.string().min(1),
    module: ExposedModuleSchema,
    label: z.string().min(1).optional(),
    order: z.number().int().default(100),
    requiredScopes: z.array(z.string().min(1)).default([]),
    providerCodes: z.array(z.string().min(1)).default([]),
    ownerOnly: z.boolean().optional(),
    requiredPermissions: z.array(PermissionSchema).min(1).optional(),
    requiredCapabilities: z.array(z.string().min(1)).min(1).optional(),
  })
  .strict()
  .superRefine((slot, context) => {
    const declared = (ADMIN_SLOTS as Record<string, AdminSlotDeclaration>)[slot.slot];
    if (!Object.hasOwn(ADMIN_SLOTS, slot.slot) || !declared) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["slot"],
        message: `Slot "${slot.slot}" is not declared by the shell; known: ${ADMIN_SLOT_NAMES.join(", ")}`,
      });
      return;
    }
    if (declared.scope !== "project" && (slot.requiredScopes.length || slot.providerCodes.length)) {
      context.addIssue({
        code: "custom",
        message: "Installation scopes and providers require a project",
      });
    }
    const organization = declared.scope === "organization";
    if (
      (!organization && slot.ownerOnly !== undefined) ||
      organization !== !!(slot.ownerOnly || slot.requiredPermissions) ||
      slot.requiredPermissions?.some(({ resource }) => !resource.startsWith("org."))
    ) {
      context.addIssue({
        code: "custom",
        message:
          "Only workspace slots take organization permissions or ownership, and must specify access",
      });
    }
    if ((declared.scope === "operator") !== !!slot.requiredCapabilities) {
      context.addIssue({
        code: "custom",
        message: "Only operator slots take capabilities, and must specify access",
      });
    }
    if (declared.label && !slot.label) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["label"],
        message: `Slot "${slot.slot}" requires a label`,
      });
    }
    if (declared.provider && slot.providerCodes.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["providerCodes"],
        message: `Provider slot "${slot.slot}" must declare at least one provider code`,
      });
    }
  });

const PageSchema = z
  .object({
    module: ExposedModuleSchema,
    defaultPath: z.string().optional(),
  })
  .strict();

/**
 * Admin module description: what it embeds into the shell. Written by the module author; the remote URL and hash
 * are added by the build.
 */
export const AdminExtensionDefinitionSchema = z
  .object({
    displayName: z.string().min(1),
    description: z.string().default(""),
    icon: IconSchema.optional(),
    sdkVersionRange: z.string().min(1).default(DEFAULT_SDK_VERSION_RANGE),
    page: PageSchema.optional(),
    navigation: z.array(NavigationSchema).default([]),
    modals: z.array(ModalSchema).default([]),
    slots: z.array(SlotSchema).default([]),
    billingRecovery: z
      .strictObject({
        balance: z.literal("recoveryBalance"),
        payment: z.literal("recoveryPayment"),
      })
      .optional(),
    /** For an App, access is additionally limited to an active installation in the project. */
    requiredPermissions: z.array(PermissionSchema).default([]),
  })
  .strict()
  .superRefine((definition, context) => {
    for (const key of ["navigation", "modals", "slots"] as const) {
      const ids = definition[key].map(({ id }) => id);
      const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
      if (duplicate) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Duplicate ${key} id "${duplicate}"`,
        });
      }
    }
    if (
      definition.requiredPermissions.length &&
      !definition.page &&
      !definition.modals.length &&
      !definition.slots.some(({ slot }) => slot.startsWith("project.")) &&
      definition.slots.some(({ slot }) => !slot.startsWith("project."))
    ) {
      context.addIssue({
        code: "custom",
        path: ["requiredPermissions"],
        message: "Use per-slot access for organization or operator contributions",
      });
    }
    if (definition.navigation.length > 0 && !definition.page) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["navigation"],
        message: "Navigation items open the extension page; declare page",
      });
    }
  });

export type AdminExtensionDefinition = z.output<typeof AdminExtensionDefinitionSchema>;

export const AppExtensionDefinitionSchema = AdminExtensionDefinitionSchema.refine(
  ({ slots, billingRecovery }) =>
    !billingRecovery && slots.every(({ slot }) => slot.startsWith("project.")),
  { path: ["slots"], message: "Apps require a project installation" },
);

/**
 * `requiredScopes` of modals and slots are checked against the App installation scopes; a service extension
 * has no installation and `grantedScopes` is empty, so such a contribution would never be shown.
 */
export function addServiceScopeIssues(
  definition: AdminExtensionDefinition,
  context: z.RefinementCtx,
  path: (string | number)[] = [],
): void {
  for (const key of ["modals", "slots"] as const) {
    definition[key].forEach((item, index) => {
      if (item.requiredScopes.length > 0) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...path, key, index, "requiredScopes"],
          message:
            `${key} "${item.id}" of a service module declares requiredScopes; ` +
            "only Apps have installation scopes, use requiredPermissions",
        });
      }
    });
  }
}

/** Built remote: the `mf-manifest.json` URL and its SHA-256. */
export const AdminRemoteBuildSchema = z
  .object({
    manifestUrl: z
      .string()
      .min(1)
      .refine((url) => !isLocalManifestUrl(url), {
        message: "Only embedded platform modules may use local manifests",
      }),
    contentHash: z.string().regex(CONTENT_HASH_PATTERN),
  })
  .strict();

/**
 * A service's `contributions.adminUi` entry: a service module with a description. `remote` is set by the build
 * (`.zaytra/build/admin/extensions.json`); an entry without it is built into the shell (`local:`).
 */
export const AdminUiContributionSchema = z
  .object({
    module: CodeSchema,
    extension: AdminExtensionDefinitionSchema,
    remote: AdminRemoteBuildSchema.optional(),
  })
  .strict()
  .superRefine((contribution, context) =>
    addServiceScopeIssues(contribution.extension, context, ["extension"]),
  );

export type AdminUiContribution = z.output<typeof AdminUiContributionSchema>;
export type AdminUiContributionInput = z.input<typeof AdminUiContributionSchema>;

/**
 * `extension.ts` of an admin module: the module description, its exposed modules and, for `admin/<module>/`,
 * the owning service.
 */
export const AdminModuleConfigSchema = z
  .object({
    /** Project service that owns the `admin/<module>/` module. Not set for a UI App. */
    service: CodeSchema.optional(),
    /** Exposed remote modules: `"./page": "./src/page.tsx"`, paths relative to the module directory. */
    exposes: z.record(ExposedModuleSchema, z.string().min(1)),
    extension: AdminExtensionDefinitionSchema,
  })
  .strict()
  .superRefine((config, context) => {
    if (config.service) {
      addServiceScopeIssues(config.extension, context, ["extension"]);
    } else if (
      config.extension.billingRecovery ||
      config.extension.slots.some(({ slot }) => !slot.startsWith("project."))
    ) {
      context.addIssue({
        code: "custom",
        path: ["extension", "slots"],
        message: "Apps require a project installation",
      });
    }
    const used = [
      config.extension.page?.module,
      ...config.extension.modals.map(({ module }) => module),
      ...config.extension.slots.map(({ module }) => module),
    ].filter((module): module is string => Boolean(module));
    for (const module of used) {
      if (!Object.hasOwn(config.exposes, module)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["exposes"],
          message: `Module "${module}" is used by the extension but not exposed`,
        });
      }
    }
  });

export type AdminModuleConfig = z.output<typeof AdminModuleConfigSchema>;

// Hand-written input interfaces (`descriptor.ts`, without Zod) must not allow what the schema would not accept.
type Assignable<From, To> = [From] extends [To] ? true : false;
const definitionInputMatches: Assignable<
  AdminExtensionDefinitionInput,
  z.input<typeof AdminExtensionDefinitionSchema>
> = true;
const moduleInputMatches: Assignable<
  AdminModuleConfigInput,
  z.input<typeof AdminModuleConfigSchema>
> = true;
void definitionInputMatches;
void moduleInputMatches;

/** `manifestUrl` of a built-in module: such a remote is not loaded via federation. */
export function isLocalManifestUrl(manifestUrl: string): boolean {
  return manifestUrl.startsWith(LOCAL_REMOTE_PREFIX);
}
