import { getConfig, type ServiceDeclaration } from "@zaytra/service-config";
import { getRegisteredService } from "@zaytra/service-config/platform";
import { registerRbacContribution } from "@zaytra/rbac";

/** The gateway checks the same permissions catalog as IAM and the subgraphs. */
export async function initializeGatewayRbac(): Promise<void> {
  for (const [name, config] of Object.entries(getConfig().services)) {
    if (config.enabled === false || name === "test") {
      continue;
    }
    const { runtimeDeclaration } = (await import(getRegisteredService(name).entryUrl)) as {
      runtimeDeclaration: ServiceDeclaration;
    };
    if (runtimeDeclaration.contributions?.rbac) {
      registerRbacContribution(name, runtimeDeclaration.contributions.rbac);
    }
  }
}
