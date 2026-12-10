import { getConfig, type ServiceDeclaration } from "@zaytra/service-config";
import { getRegisteredService } from "@zaytra/service-config/platform";
import { registerRbacContribution } from "@zaytra/rbac";

type ServiceContributions = NonNullable<ServiceDeclaration["contributions"]>;

/** A built `defineService` entry: `zaytra codegen` writes the declaration next to the bundle. */
interface GeneratedServiceEntry {
  readonly loadGeneratedDeclaration: (directory: string) => ServiceDeclaration;
}

/** An explicit `defineService` default export: options carry the static contributions. */
interface DefinedServiceEntry {
  readonly declaration?: ServiceDeclaration;
  readonly options?: { readonly contributions?: ServiceContributions };
}

const SERVICE_DEFINITION = Symbol.for("zaytra.service-definition");

/**
 * Contributions of a service entry in every bootstrap format: the Nest `runtimeDeclaration`, the
 * generated `defineService` entry and an explicit `defineService` default export. Only the static
 * declaration is read: the dynamic part of `defineService` adds workflows, not contributions.
 */
export function serviceContributions(
  name: string,
  entry: Record<string, unknown>,
  assets: string,
): ServiceContributions | undefined {
  if (typeof entry.loadGeneratedDeclaration === "function") {
    const declaration = (entry as unknown as GeneratedServiceEntry).loadGeneratedDeclaration(
      assets,
    );
    if (declaration.service !== name) {
      throw new Error(`Service "${name}" has a foreign generated declaration`);
    }
    return declaration.contributions;
  }
  const definition = entry.default as (DefinedServiceEntry & Record<symbol, unknown>) | undefined;
  if (typeof definition === "object" && definition !== null && definition[SERVICE_DEFINITION]) {
    return definition.declaration?.contributions ?? definition.options?.contributions;
  }
  const declaration = entry.runtimeDeclaration as ServiceDeclaration | undefined;
  if (!declaration) {
    throw new Error(`Service "${name}" has no runtime declaration`);
  }
  return declaration.contributions;
}

/** The gateway checks the same permissions catalog as IAM and the subgraphs. */
export async function initializeGatewayRbac(): Promise<void> {
  for (const [name, config] of Object.entries(getConfig().services)) {
    if (config.enabled === false || name === "test") {
      continue;
    }
    const unit = getRegisteredService(name);
    const entry = (await import(unit.entryUrl)) as Record<string, unknown>;
    const rbac = serviceContributions(name, entry, unit.assets)?.rbac;
    if (rbac) {
      registerRbacContribution(name, rbac);
    }
  }
}
