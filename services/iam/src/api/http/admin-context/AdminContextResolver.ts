import { getCache, iamTags } from "@zaytra/cache";
import { permissionsQuery } from "../../../cache/queries.js";
import { Actions, listResources, type Action, type ResourceName } from "@zaytra/rbac";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Util } from "casbin";
import type {
  AdminPermission,
  ContextProject,
  ResolvedAdminAccessContext,
} from "@zaytra/request-context";
import type { Domain } from "../../../casbin/CasbinService.js";
import type { Kernel } from "../../../kernel/Kernel.js";

export interface AdminContextResolveInput {
  readonly accessToken: string;
  readonly organizationId?: string;
  readonly projectName?: string;
}

interface ProjectLookupResult {
  readonly project: ContextProject | null;
  readonly userErrors: readonly {
    readonly code: string;
    readonly message: string;
  }[];
}

const IMPLIED_ACTIONS = {
  read: ["read"],
  write: ["read", "write"],
  admin: ["read", "write", "admin"],
} as const satisfies Readonly<Record<Action, readonly Action[]>>;

export class AdminContextResolver {
  constructor(private readonly kernel: Kernel) {}

  async resolve(input: AdminContextResolveInput): Promise<ResolvedAdminAccessContext | null> {
    const parsed = await this.kernel.repository.user.parseJwt(input.accessToken);
    if (!parsed.success || !parsed.payload) return null;
    const [validated, resolvedProject] = await Promise.all([
      this.kernel.repository.user.validateVerifiedJwt(parsed.payload),
      input.projectName
        ? this.kernel
            .getServices()
            .broker.call<ProjectLookupResult, { readonly name: string }>(
              "project.getCurrentProject",
              {
                name: input.projectName,
              },
            )
        : Promise.resolve(null),
    ]);
    if (!validated) {
      return null;
    }

    const user = Object.freeze({
      id: validated.user.id,
      name: validated.user.name,
      email: validated.user.email,
    });
    const isSiteAdmin = validated.user.admin;

    if (!input.projectName && !input.organizationId) {
      return Object.freeze({
        user,
        sessionId: validated.sessionId,
        organizationId: null,
        project: null,
        permissions: Object.freeze([]),
        isSiteAdmin,
        isOrganizationOwner: false,
      });
    }

    let organizationId: string | undefined;
    if (input.organizationId) {
      try {
        organizationId = decodeGlobalIdByType(input.organizationId, GlobalIdEntity.Organization);
      } catch {
        return null;
      }
    }

    let project: ContextProject | null = null;
    if (input.projectName) {
      project = resolvedProject?.project ?? null;
      if (!project || (organizationId !== undefined && organizationId !== project.organizationId)) {
        return null;
      }
      organizationId = project.organizationId;
    }
    if (!organizationId) {
      return null;
    }

    await getCache().depend(iamTags.org(organizationId));
    if (!(await this.kernel.repository.organization.findById(organizationId))) return null;

    const [member, resolvedPermissions] = await Promise.all([
      isSiteAdmin
        ? Promise.resolve(null)
        : this.kernel.repository.organization.findMember(organizationId, validated.user.id),
      isSiteAdmin
        ? Promise.resolve(Object.freeze<AdminPermission[]>([]))
        : project
          ? this.resolvePermissions(organizationId, project.id, validated.user.id)
          : this.resolveRolePermissions(
              organizationId,
              validated.user.id,
              "org",
              resourcesFor("org"),
            ),
    ]);
    if (!isSiteAdmin && !member) {
      return null;
    }

    const isOrganizationOwner = member?.isOwner ?? false;
    const permissions =
      isSiteAdmin || isOrganizationOwner
        ? Object.freeze<AdminPermission[]>([])
        : resolvedPermissions;

    return Object.freeze({
      user,
      sessionId: validated.sessionId,
      organizationId,
      project: project ? Object.freeze({ ...project }) : null,
      permissions,
      isSiteAdmin,
      isOrganizationOwner,
    });
  }

  private async resolvePermissions(
    organizationId: string,
    projectId: string,
    userId: string,
  ): Promise<readonly AdminPermission[]> {
    const projectDomain = `project:${projectId}` as const;
    const [organizationPermissions, projectPermissions] = await Promise.all([
      this.resolveRolePermissions(organizationId, userId, "org", resourcesFor("org")),
      this.resolveRolePermissions(organizationId, userId, projectDomain, resourcesFor("project")),
    ]);

    return Object.freeze([...organizationPermissions, ...projectPermissions]);
  }

  private async resolveRolePermissions(
    organizationId: string,
    userId: string,
    domain: AdminPermission["domain"],
    resources: readonly ResourceName[],
  ): Promise<readonly AdminPermission[]> {
    return getCache().get(permissionsQuery, { organizationId, userId, domain }, async () => {
      const role = await this.kernel.repository.organization.findAssignedRole(
        organizationId,
        userId,
        domain,
      );
      if (!role || role.domain !== domain) {
        return Object.freeze([]);
      }

      const policies = await this.kernel.repository.casbin.getPoliciesForRoleInDomain(
        organizationId,
        role.name,
        domain as Domain,
      );
      const permissionKeys = new Set<string>();

      for (const [, , resourcePattern, grantedAction] of policies) {
        if (!isAction(grantedAction)) {
          continue;
        }

        for (const resource of resources) {
          if (!Util.keyMatchFunc(resource, resourcePattern)) {
            continue;
          }

          for (const action of IMPLIED_ACTIONS[grantedAction]) {
            permissionKeys.add(permissionKey(resource, action));
          }
        }
      }

      const permissions = resources.flatMap((resource) =>
        Actions.flatMap((action) =>
          permissionKeys.has(permissionKey(resource, action))
            ? [
                Object.freeze({
                  domain,
                  resource,
                  action,
                }),
              ]
            : [],
        ),
      );

      return Object.freeze(permissions);
    });
  }
}

function isAction(value: string): value is Action {
  return (Actions as readonly string[]).includes(value);
}

function permissionKey(resource: ResourceName, action: Action): string {
  return `${resource}\u0000${action}`;
}

function resourcesFor(domain: "org" | "project"): readonly ResourceName[] {
  const domains = domain === "org" ? (["org", "project"] as const) : (["project"] as const);
  return domains.flatMap((kind) => listResources(kind).map(([name]) => name as ResourceName));
}
