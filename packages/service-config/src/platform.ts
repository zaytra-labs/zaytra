/**
 * Platform-only API: the manifest of built platform units and the declaration type of platform
 * services. Platform code imports it from `@zaytra/service-config/platform`; the public
 * `zaytra/config` subpath does not expose it.
 */
import type { PlatformEventType } from "@zaytra/event-contracts/platform";
// Self-reference, not `./declaration.js`: the platform entry is bundled separately, and a relative
// import would give it its own copy of the declaration types and of the configuration loader.
import type { ServiceDeclaration } from "@zaytra/service-config";

export * from "./platform-manifest.js";
export {
  databaseConnectionUrl,
  substituteEnvVars,
  withWorkflowDatabase,
} from "./project-config.js";
export * from "./unit-registry.js";
export * from "./admin-extensions.js";
export * from "./admin-dev.js";
export * from "./instance-policy.js";

/** Declaration of a platform service: its contributions may also name its own internal events. */
export type PlatformServiceDeclaration = ServiceDeclaration<PlatformEventType>;
