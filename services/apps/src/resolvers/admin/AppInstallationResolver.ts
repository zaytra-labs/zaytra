import { and, eq, inArray } from "drizzle-orm";
import { appInstallationReceiverTokens } from "../../repositories/models/index.js";
import { receiverEndpointDescriptor } from "../../control-plane/AppInstallationReceiverTokenStore.js";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import type { AppInstallationRecord } from "../../control-plane/types.js";
import type {
  AppInstallationLifecycleOperationsArgs,
  AppInstallationManifestSnapshotsArgs,
} from "../../api/graphql-admin/generated/types.js";
import { AppsType } from "./AppsType.js";

@SubgraphReference()
@TypePolicy<AppInstallationResolver>({
  resource: "project.apps",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class AppInstallationResolver extends AppsType<string, AppInstallationRecord> {
  async $preload(): Promise<AppInstallationRecord> {
    const installation = await this.$ctx.loaders.installation.load(this.$props);
    if (!installation) {
      throw new PreloadNotFoundError(`App installation "${this.$props}" not found`);
    }
    return installation;
  }

  id() {
    return this.encodeId(this.$props, GlobalIdEntity.AppInstallation);
  }

  appCode() {
    return this.$get("appCode");
  }

  status() {
    return this.$get("status");
  }

  installedVersion() {
    return this.$get("installedVersion");
  }

  targetVersion() {
    return this.$get("targetVersion");
  }

  manifestHash() {
    return this.$get("manifestHash");
  }

  async receiverEndpoint() {
    const rows = await this.$ctx.repository.db
      .select({
        id: appInstallationReceiverTokens.id,
        status: appInstallationReceiverTokens.status,
        tokenHint: appInstallationReceiverTokens.tokenHint,
        endpointConfirmedAt: appInstallationReceiverTokens.endpointConfirmedAt,
        retireAt: appInstallationReceiverTokens.retireAt,
        maxUrlValidUntil: appInstallationReceiverTokens.maxUrlValidUntil,
      })
      .from(appInstallationReceiverTokens)
      .where(
        and(
          eq(appInstallationReceiverTokens.installationId, this.$props),
          inArray(appInstallationReceiverTokens.status, ["ACTIVE", "RETIRING"]),
        ),
      );
    return receiverEndpointDescriptor(rows);
  }

  configuredSecretNames() {
    return this.$ctx.repository.secret.listActiveNames(this.$props);
  }

  configuration() {
    return this.$get("configuration");
  }

  async readiness() {
    const manifestHash = await this.$get("manifestHash");
    const snapshots = await this.$ctx.installations.listManifestSnapshots(this.$props);
    const accepted = snapshots.find((snapshot) => snapshot.manifestHash === manifestHash);
    const capabilities: (string | null)[] = [
      null,
      ...new Set(accepted?.manifest.capabilities.map((item) => item.key) ?? []),
    ];
    return Promise.all(
      capabilities.map((capability) =>
        this.$ctx.broker.call("apps.getCapabilityReadiness", {
          installationId: this.$props,
          projectId: this.$ctx.project.id,
          organizationId: this.$ctx.project.organizationId,
          capability,
        }),
      ),
    );
  }

  healthStatus() {
    return this.$get("healthStatus");
  }

  async lastError() {
    const [code, message] = await Promise.all([
      this.$get("lastErrorCode"),
      this.$get("lastErrorMessage"),
    ]);
    return message === null
      ? null
      : {
          code: code ?? "APP_ERROR",
          message,
        };
  }

  async installedByUserId() {
    const userId = await this.$get("installedByUserId");
    return userId ? this.encodeId(userId, GlobalIdEntity.User) : null;
  }

  async scopes() {
    const scopes = await this.$ctx.loaders.scopesByInstallation.load(this.$props);
    return scopes.map((scope) => ({
      scope: scope.scope,
      grantedAt: scope.grantedAt,
      revokedAt: scope.revokedAt,
      granted: scope.revokedAt === null,
    }));
  }

  async capabilities() {
    const bindings = await this.$ctx.loaders.capabilityBindingsByInstallation.load(this.$props);
    return Promise.all(bindings.map((binding) => this.resolvers.appCapabilityBinding(binding.id)));
  }

  lifecycleOperations(args: AppInstallationLifecycleOperationsArgs) {
    return this.resolvers.appLifecycleOperationConnection({
      installationId: this.$props,
      input: args,
    });
  }

  manifestSnapshots(args: AppInstallationManifestSnapshotsArgs) {
    return this.resolvers.appManifestSnapshotConnection({
      installationId: this.$props,
      input: args,
    });
  }

  installedAt() {
    return this.$get("installedAt");
  }

  suspendedAt() {
    return this.$get("suspendedAt");
  }

  uninstalledAt() {
    return this.$get("uninstalledAt");
  }

  createdAt() {
    return this.$get("createdAt");
  }

  updatedAt() {
    return this.$get("updatedAt");
  }
}
