import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  ADMIN_EXTENSION_CODE_PATTERN,
  AdminExtensionDefinitionSchema,
  AdminRemoteBuildSchema,
  addServiceScopeIssues,
  adminExtensionKey,
} from "@zaytra/admin-contract";
import { resolveProjectRoot } from "@zaytra/service-config";
import {
  ADMIN_EXTENSIONS_FILE,
  PROJECT_BUILD_DIR,
  adminExtensionsDevPath,
  isAdminDevMode,
} from "./admin-dev.js";

const CodeSchema = z.string().regex(ADMIN_EXTENSION_CODE_PATTERN, "Expected a kebab-case name");

/** Message catalog language code: `en`, `ru`, `pt-BR`. */
const LocaleSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/, "Expected a language code");

/**
 * A built project admin module: the owner service or App, the remote (`mf-manifest.json` and its
 * SHA-256) and the module description per the `@zaytra/admin-contract` contract. For an App module the module name
 * matches the App code.
 */
export const BuiltAdminExtensionSchema = z
  .object({
    module: CodeSchema,
    owner: z
      .object({
        kind: z.enum(["service", "app"]),
        code: CodeSchema,
      })
      .strict(),
    remote: AdminRemoteBuildSchema,
    /** Languages of the `<module>/locales/<lang>.json` catalogs built into the remote. */
    locales: z
      .array(LocaleSchema)
      .default([])
      .refine((locales) => new Set(locales).size === locales.length, "Locales must be unique"),
    extension: AdminExtensionDefinitionSchema,
  })
  .strict()
  .superRefine((entry, context) => {
    if (entry.owner.kind === "app" && entry.module !== entry.owner.code) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["module"],
        message: `Admin module of App "${entry.owner.code}" must be named after the App`,
      });
    }
    if (entry.owner.kind === "service") {
      addServiceScopeIssues(entry.extension, context, ["extension"]);
    } else if (
      entry.extension.billingRecovery ||
      entry.extension.slots.some(({ slot }) => !slot.startsWith("project."))
    ) {
      context.addIssue({
        code: "custom",
        path: ["extension", "slots"],
        message: "Apps require a project installation",
      });
    }
  });

/** `.zaytra/build/admin/extensions.json`: written by `zaytra admin build`. */
export const AdminExtensionsManifestSchema = z
  .object({
    version: z.literal(1),
    extensions: z.array(BuiltAdminExtensionSchema),
  })
  .strict()
  .superRefine((manifest, context) => {
    const keys = new Set<string>();
    manifest.extensions.forEach((entry, index) => {
      const key = adminExtensionKey(entry.owner, entry.module);
      if (keys.has(key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["extensions", index],
          message: `Admin extension "${key}" is listed more than once`,
        });
      }
      keys.add(key);
    });
  });

export type BuiltAdminExtension = z.output<typeof BuiltAdminExtensionSchema>;
export type BuiltAdminExtensionInput = z.input<typeof BuiltAdminExtensionSchema>;
export type AdminExtensionsManifest = z.output<typeof AdminExtensionsManifestSchema>;
export type AdminExtensionsManifestInput = z.input<typeof AdminExtensionsManifestSchema>;

export function adminExtensionsPath(): string {
  return path.join(resolveProjectRoot(), PROJECT_BUILD_DIR, ADMIN_EXTENSIONS_FILE);
}

/**
 * Built project admin modules; without `zaytra admin build` there are none. With `ZAYTRA_ADMIN_DEV=1` and
 * an existing `extensions.dev.json` (`zaytra admin dev`), dev descriptors are taken. An invalid file is
 * a startup error with the file path: a description with an unknown slot or without a declared page never
 * reaches the shell.
 */
export function loadAdminExtensions(): readonly BuiltAdminExtension[] {
  const devFile = isAdminDevMode() ? adminExtensionsDevPath(resolveProjectRoot()) : undefined;
  const file = devFile && fs.existsSync(devFile) ? devFile : adminExtensionsPath();
  if (!fs.existsSync(file)) {
    return [];
  }
  const parsed = AdminExtensionsManifestSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid admin extensions manifest ${file}: ${issues}`);
  }
  return parsed.data.extensions;
}
