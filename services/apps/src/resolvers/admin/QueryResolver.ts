import { GlobalIdEntity, type GlobalIdType } from "@zaytra/graphql-global-id";
import { ApolloQuery, TypePolicy } from "@zaytra/graphql-resolver";
import { AppsType } from "./AppsType.js";
import { resolveAdminExtensions } from "../../admin-extensions/AdminExtensionCatalog.js";
import type {
  AppsQueryAppDefinitionArgs,
  AppsQueryAppsArgs,
  AppsQueryAppInstallationArgs,
  AppsQueryAppLifecycleOperationArgs,
} from "../../api/graphql-admin/generated/types.js";

@ApolloQuery
export class QueryResolver extends AppsType<Record<string, never>> {
  appsQuery() {
    return this.resolvers.appsQuery({});
  }

  /**
   * Admin extensions of the current project. The field is outside `appsQuery`: the namespace
   * requires `project.apps:read`, while a service UI is visible according to its own
   * `requiredPermissions`.
   */
  async adminExtensions() {
    if (!this.$ctx.hasUser) {
      return [];
    }
    const project = this.$ctx.project;
    const { loaders } = this.$ctx;
    const descriptors = await resolveAdminExtensions(this.$ctx.adminExtensions, {
      authorize: ({ resource, action }) =>
        this.authProvider.authorize({
          resource,
          action,
          organizationId: project.organizationId,
          domain: resource.startsWith("org.") ? "org" : `project:${project.id}`,
        }),
      installation: async (appCode) => {
        const installation = await loaders.installationByAppCode.load(appCode);
        if (!installation) {
          return null;
        }
        const scopes = await loaders.scopesByInstallation.load(installation.id);
        return {
          id: installation.id,
          status: installation.status,
          installedVersion: installation.installedVersion,
          grantedScopes: scopes.filter(({ revokedAt }) => !revokedAt).map(({ scope }) => scope),
        };
      },
    });
    return descriptors.map((descriptor) => ({
      ...descriptor,
      owner: { kind: descriptor.owner.kind.toUpperCase(), code: descriptor.owner.code },
      installationId: descriptor.installationId
        ? this.encodeId(descriptor.installationId, GlobalIdEntity.AppInstallation)
        : null,
    }));
  }
}

@TypePolicy<AppsQueryResolver>({
  resource: "project.apps",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AppsQueryResolver extends AppsType<Record<string, never>> {
  appDefinition(args: AppsQueryAppDefinitionArgs) {
    const appCode = args.code;
    return appCode && this.$ctx.runtimes.get(appCode)
      ? this.resolvers.appDefinition(appCode)
      : null;
  }

  apps(args: AppsQueryAppsArgs = {}) {
    return this.resolvers.appConnection({
      first: args.first ?? undefined,
      after: args.after ?? undefined,
      last: args.last ?? undefined,
      before: args.before ?? undefined,
      where: args.where ?? undefined,
      orderBy: args.orderBy ?? undefined,
    });
  }

  async appInstallation(args: AppsQueryAppInstallationArgs) {
    const id = this.safeDecodeId(args.id, GlobalIdEntity.AppInstallation);
    if (!id) {
      return null;
    }
    const installation = await this.$ctx.loaders.installation.load(id);
    return installation ? this.resolvers.appInstallation(installation.id) : null;
  }

  async appLifecycleOperation(args: AppsQueryAppLifecycleOperationArgs) {
    const id = this.safeDecodeId(args.id, GlobalIdEntity.AppLifecycleOperation);
    if (!id) {
      return null;
    }
    const operation = await this.$ctx.loaders.lifecycleOperation.load(id);
    return operation ? this.resolvers.appLifecycleOperation(operation.id) : null;
  }

  private safeDecodeId(globalId: string, expectedType: GlobalIdType): string | null {
    try {
      return this.decodeId(globalId, expectedType);
    } catch {
      return null;
    }
  }
}
