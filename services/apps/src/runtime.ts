import type { PlatformServiceDeclaration as ServiceDeclaration } from "@zaytra/service-config/platform";
import { runtimeDeclaration as platformDeclaration } from "./runtime-declaration.js";
import { appWorkflowDeclarations, discoverApps } from "./runtime/app-discovery.js";

/** Platform workflows plus the workflows declared by the manifests of the configured Apps. */
export const runtimeDeclaration: ServiceDeclaration = {
  ...platformDeclaration,
  workflows: [
    ...platformDeclaration.workflows,
    ...appWorkflowDeclarations((await discoverApps()).map(({ definition }) => definition)),
  ],
};
export const loadServiceModule = () => import("./apps.module.js");
