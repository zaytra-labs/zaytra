import { AppCapabilityBindingResolver } from "./AppCapabilityBindingResolver.js";
import { AppConnectionResolver } from "./AppConnectionResolver.js";
import { AppDefinitionResolver } from "./AppDefinitionResolver.js";
import { AppInstallationResolver } from "./AppInstallationResolver.js";
import { AppLifecycleOperationConnectionResolver } from "./AppLifecycleOperationConnectionResolver.js";
import { AppLifecycleOperationResolver } from "./AppLifecycleOperationResolver.js";
import { AppManifestSnapshotConnectionResolver } from "./AppManifestSnapshotConnectionResolver.js";
import { AppManifestSnapshotResolver } from "./AppManifestSnapshotResolver.js";
import { AppInstallationMutationResolver } from "./mutations/AppInstallationMutationResolver.js";
import { AppsQueryResolver } from "./QueryResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  appConnection: AppConnectionResolver,
  appDefinition: AppDefinitionResolver,
  appInstallation: AppInstallationResolver,
  appCapabilityBinding: AppCapabilityBindingResolver,
  appLifecycleOperation: AppLifecycleOperationResolver,
  appLifecycleOperationConnection: AppLifecycleOperationConnectionResolver,
  appManifestSnapshot: AppManifestSnapshotResolver,
  appManifestSnapshotConnection: AppManifestSnapshotConnectionResolver,
  appInstallationMutation: AppInstallationMutationResolver,
  appsQuery: AppsQueryResolver,
});

export type ResolverRegistry = ReturnType<typeof getResolverRegistry>;
