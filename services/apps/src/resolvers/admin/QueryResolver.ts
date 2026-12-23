import { GlobalIdEntity, type GlobalIdType } from "@zaytra/graphql-global-id";
import { TypePolicy } from "@zaytra/graphql-resolver";
import { AppsType } from "./AppsType.js";
import { resolveAdminExtensions } from "../../admin-extensions/AdminExtensionCatalog.js";
import type {
  QueryAppsArgs,
  QueryAppInstallationArgs,
} from "../../api/graphql-admin/generated/types.js";

export class QueryResolver extends AppsType<Record<string, never>> {
  /** Extensions have their own permissions, independent of catalog access. */
  async adminExtensions() {
    if (!this.$ctx.hasUser) {
      return [];
    }
    const claims = this.$ctx.adminContext;
    const project = this.$ctx.hasProject ? this.$ctx.project : undefined;
    const organizationId = project?.organizationId ?? claims?.organizationId;
    if (!organizationId) {
      return [];
    }
    const { loaders } = this.$ctx;
    const descriptors = await resolveAdminExtensions(this.$ctx.adminExtensions, {
      scope: project ? "project" : "organization",
      isOwner: claims?.isOrganizationOwner === true,
      authorize: ({ resource, action }) =>
        this.authProvider.authorize({
          resource,
          action,
          organizationId,
          domain: resource.startsWith("org.") ? "org" : `project:${project!.id}`,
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
  apps(args: QueryAppsArgs = {}) {
    return this.resolvers.appConnection({
      first: args.first ?? undefined,
      after: args.after ?? undefined,
      last: args.last ?? undefined,
      before: args.before ?? undefined,
      where: args.where ?? undefined,
      orderBy: args.orderBy ?? undefined,
    });
  }

  async appInstallation(args: QueryAppInstallationArgs) {
    const id = this.safeDecodeId(args.id, GlobalIdEntity.AppInstallation);
    if (!id) {
      return null;
    }
    const installation = await this.$ctx.loaders.installation.load(id);
    return installation ? this.resolvers.appInstallation(installation.id) : null;
  }

  private safeDecodeId(globalId: string, expectedType: GlobalIdType): string | null {
    try {
      return this.decodeId(globalId, expectedType);
    } catch {
      return null;
    }
  }
}
