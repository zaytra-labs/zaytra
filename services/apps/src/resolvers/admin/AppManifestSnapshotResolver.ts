import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import type { AppManifestSnapshotRecord } from "../../repositories/manifest/AppManifestSnapshotRepository.js";
import { AppsType } from "./AppsType.js";

@SubgraphReference()
@TypePolicy<AppManifestSnapshotResolver>({
  resource: "project.apps",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class AppManifestSnapshotResolver extends AppsType<string, AppManifestSnapshotRecord> {
  async $preload(): Promise<AppManifestSnapshotRecord> {
    const snapshot = await this.$ctx.loaders.manifestSnapshot.load(this.$props);
    if (!snapshot) {
      throw new PreloadNotFoundError(`App manifest snapshot "${this.$props}" not found`);
    }
    return snapshot;
  }

  id() {
    return this.encodeId(this.$props, GlobalIdEntity.AppManifestSnapshot);
  }

  appCode() {
    return this.$get("appCode");
  }

  version() {
    return this.$get("version");
  }

  manifestHash() {
    return this.$get("manifestHash");
  }

  manifest() {
    return this.$get("manifest");
  }

  createdAt() {
    return this.$get("createdAt");
  }
}
