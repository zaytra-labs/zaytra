import { TypePolicy } from "@zaytra/graphql-resolver";
import type { AppManifestSnapshotConnectionInput } from "../../repositories/manifest/AppManifestSnapshotRepository.js";
import {
  BaseConnectionResolver,
  type ConnectionData,
} from "./connection/BaseConnectionResolver.js";

export interface AppManifestSnapshotConnectionResolverInput {
  readonly installationId: string;
  readonly input: AppManifestSnapshotConnectionInput;
}

@TypePolicy<AppManifestSnapshotConnectionResolver>({
  resource: "project.apps",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AppManifestSnapshotConnectionResolver extends BaseConnectionResolver<AppManifestSnapshotConnectionResolverInput> {
  $preload(): Promise<ConnectionData> {
    return this.$ctx.repository.manifestSnapshot.getConnection(
      this.$props.installationId,
      this.$props.input,
    );
  }

  createNodeResolver(nodeId: string) {
    return this.resolvers.appManifestSnapshot(nodeId);
  }
}
