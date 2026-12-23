import { registerAuditContract } from "@zaytra/event-contracts";
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import { registerRbacContribution } from "@zaytra/rbac";
import {
  limitSchema,
  registerLimits,
  collectContributions,
  type ServiceContributions,
  type ServiceDeclaration,
} from "@zaytra/service-config";
import { z, type ZodType } from "zod";

type ContributionKey = keyof ServiceContributions<string>;

/** Platform registry: the shape of a service contribution and, if needed, registration at runtime startup. */
export interface ContributionRegistry<K extends ContributionKey = ContributionKey> {
  readonly key: K;
  readonly schema: ZodType;
  /** Called with all contributions in declaration order; registries without it are read by the owner. */
  readonly register?: (
    contributions: { service: string; value: NonNullable<ServiceContributions<string>[K]> }[],
  ) => void;
}

const eventTypes = z.array(z.string().min(1));

/**
 * Table of platform registries. A new registry is added here, not to the bootstrap code. The registries
 * are filled by the bootstrap of each runtime from the declarations of all services before modules are loaded.
 */
export const platformContributionRegistries: readonly ContributionRegistry[] = [
  { key: "instanceEvents", schema: eventTypes } satisfies ContributionRegistry<"instanceEvents">,
  {
    key: "limits",
    schema: z.array(limitSchema),
    register: (values) => registerLimits(values as never),
  } satisfies ContributionRegistry<"limits">,
  {
    key: "rbac",
    schema: z
      .object({
        resources: z
          .record(z.string(), z.object({ displayName: z.string(), description: z.string() }))
          .optional(),
        operator: z
          .object({
            capabilities: z.array(z.string()),
            roleGrants: z.record(z.string(), z.array(z.string())),
          })
          .strict()
          .optional(),
        roleGrants: z
          .record(
            z.string(),
            z.record(
              z.string(),
              z.array(
                z.object({ resource: z.string(), action: z.enum(["read", "write", "admin"]) }),
              ),
            ),
          )
          .optional(),
      })
      .strict(),
    register: (contributions) => {
      for (const { service, value } of contributions) {
        registerRbacContribution(service, value as never);
      }
    },
  } satisfies ContributionRegistry<"rbac">,
  {
    key: "auditedEvents",
    schema: eventTypes,
    register: (contributions) => {
      for (const { service, value } of contributions) {
        for (const eventType of value) {
          registerAuditContract(eventType, { service, scope: "PROJECT" });
        }
      }
    },
  } satisfies ContributionRegistry<"auditedEvents">,
  {
    key: "auditContracts",
    schema: z.array(
      z
        .strictObject({
          eventType: z.string().min(1),
          scope: z.enum(["PROJECT", "ORGANIZATION", "INSTANCE"]),
          privateOnly: z.boolean().optional(),
          commands: eventTypes.optional(),
          targets: eventTypes.optional(),
          visiblePaths: eventTypes.optional(),
        })
        .refine(
          (c) =>
            c.scope !== "INSTANCE" || !!(c.commands?.length && c.targets?.length && c.visiblePaths),
          "Instance facts require commands, targets and a visible path allowlist",
        ),
    ),
    register: (contributions) => {
      for (const { service, value } of contributions) {
        for (const { eventType, ...policy } of value) {
          registerAuditContract(eventType, { service, ...policy });
        }
      }
    },
  } satisfies ContributionRegistry<"auditContracts">,
  {
    key: "globalIdTypes",
    schema: z.record(z.string(), z.number().int()),
    register: (contributions) => {
      // A type has one owner: two services that declare the same type, even with the same code,
      // would share its IDs.
      const owners = new Map<string, string>();
      for (const { service, value } of contributions) {
        for (const type of Object.keys(value)) {
          const owner = owners.get(type);
          if (owner !== undefined && owner !== service) {
            throw new Error(`Services ${owner} and ${service} both declare Global ID type ${type}`);
          }
          owners.set(type, service);
        }
      }
      for (const { service, value } of contributions) {
        try {
          registerGlobalIdTypes(value);
        } catch (error) {
          throw new Error(
            `Service ${service} has an invalid globalIdTypes contribution: ${(error as Error).message}`,
            { cause: error },
          );
        }
      }
    },
  } satisfies ContributionRegistry<"globalIdTypes">,
  {
    key: "notificationDefinitions",
    schema: z.array(z.object({ key: z.string().min(1) }).passthrough()),
  } satisfies ContributionRegistry<"notificationDefinitions">,
  {
    key: "appCapabilities",
    schema: z.array(z.object({ key: z.string().min(1) }).passthrough()),
  } satisfies ContributionRegistry<"appCapabilities">,
  {
    key: "adminUi",
    schema: z.array(z.object({}).passthrough()),
  } satisfies ContributionRegistry<"adminUi">,
] as readonly ContributionRegistry[];

/** Validates the contributions of all services and fills the platform registries. */
export function registerPlatformContributions(
  declarations: readonly ServiceDeclaration<string>[],
  registries: readonly ContributionRegistry[] = platformContributionRegistries,
): void {
  const known = new Set(registries.map((registry) => registry.key));
  for (const declaration of declarations) {
    for (const key of Object.keys(declaration.contributions ?? {})) {
      if (!known.has(key as ContributionKey)) {
        throw new Error(`Service ${declaration.service} contributes to unknown registry ${key}`);
      }
    }
  }
  for (const registry of registries) {
    const contributions = collectContributions(registry.key, declarations);
    for (const { service, value } of contributions) {
      const parsed = registry.schema.safeParse(value);
      if (!parsed.success) {
        throw new Error(
          `Service ${service} has an invalid ${registry.key} contribution: ${parsed.error.message}`,
        );
      }
    }
    registry.register?.(contributions as never);
  }
}
