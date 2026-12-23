import {
  canReadApplications,
  requireAdminContext,
} from "../../../resolvers/admin/adminReadContext.js";
import { decodeProjectArgument } from "../../../resolvers/admin/projectArguments.js";
import { LocaleCode } from "@zaytra/reference-data";
import { authorizeAdminContext } from "@zaytra/request-context";
import {
  ProjectResolver,
  ProjectOrganizationResolver,
} from "../../../resolvers/admin/ProjectResolver.js";
import { parseGraphqlInfo } from "@zaytra/graphql-resolver";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { GraphQLResolveInfo } from "graphql";
import type { ServiceContext } from "../../../context/index.js";
import { UserResolver } from "../../../resolvers/admin/UserResolver.js";
import { z } from "zod";
import { organizationGlobalId } from "../../../resolvers/admin/organizationGlobalId.js";
import { ApplicationResolver } from "../../../resolvers/admin/ApplicationResolver.js";
import { visibleOrganizationId } from "../../../resolvers/admin/OrganizationQueryResolver.js";
import { OrganizationResolver } from "../../../resolvers/admin/OrganizationResolver.js";
import { MembershipResolver } from "../../../resolvers/admin/MembershipResolver.js";
import { MemberResolver, type MemberInput } from "../../../resolvers/admin/MemberResolver.js";
import type { Domain } from "@zaytra/rbac";
import type {
  Resolvers,
  User,
  Organization,
  Application,
  Membership,
  Member,
  Project,
} from "../generated/types.js";

/**
 * Resolves user using UserResolver
 * @param userId - The user id (from better-auth)
 */
export async function resolveUser(
  userId: string,
  ctx: ServiceContext,
  info: GraphQLResolveInfo,
  fieldPath?: string,
): Promise<User | null> {
  const fieldInfo = fieldPath ? parseGraphqlInfo(info, fieldPath) : parseGraphqlInfo(info);
  return UserResolver.load(userId, fieldInfo, ctx) as Promise<User | null>;
}

/**
 * Resolves organization using OrganizationResolver
 * @param organizationId - The organization id
 */
export async function resolveOrganization(
  organizationId: string,
  ctx: ServiceContext,
  info: GraphQLResolveInfo,
  fieldPath?: string,
): Promise<Organization | null> {
  const fieldInfo = fieldPath ? parseGraphqlInfo(info, fieldPath) : parseGraphqlInfo(info);
  return OrganizationResolver.load(organizationId, fieldInfo, ctx) as Promise<Organization | null>;
}

/**
 * Resolves membership using MembershipResolver
 * @param domain - The domain identifier ("org" for organization, or "project:{id}")
 * @param organizationId - The organization ID
 */
export async function resolveMembership(
  domain: Domain,
  organizationId: string,
  ctx: ServiceContext,
  info: GraphQLResolveInfo,
  fieldPath?: string,
): Promise<Membership | null> {
  const fieldInfo = fieldPath ? parseGraphqlInfo(info, fieldPath) : parseGraphqlInfo(info);
  return MembershipResolver.load(
    { domain, organizationId },
    fieldInfo,
    ctx,
  ) as Promise<Membership | null>;
}

/**
 * Resolves member using MemberResolver
 * @param input - Member input with userId, role, domain, organizationId
 */
export async function resolveMember(
  input: MemberInput,
  ctx: ServiceContext,
  info: GraphQLResolveInfo,
  fieldPath?: string,
): Promise<Member | null> {
  const fieldInfo = fieldPath ? parseGraphqlInfo(info, fieldPath) : parseGraphqlInfo(info);
  return MemberResolver.load(input, fieldInfo, ctx) as Promise<Member | null>;
}

export const typeResolvers: Partial<Resolvers> = {
  // GraphQL uses enum names such as pt_BR. The profile and Intl use pt-BR.
  LocaleCode,

  // UserError interface resolver
  UserError: {
    __resolveType: () => "GenericUserError",
  },

  User: {
    __resolveReference: async (
      reference: { __typename: "User"; id: string },
      ctx: ServiceContext,
      info: GraphQLResolveInfo,
    ) => resolveUser(decodeGlobalIdByType(reference.id, GlobalIdEntity.User), ctx, info),
  },

  Organization: {
    __resolveReference: async (reference, ctx, info) => {
      const organizationId = decodeProjectArgument(reference.id, GlobalIdEntity.Organization);
      if (!organizationId) {
        return null;
      }
      const visible = await visibleOrganizationId(ctx, { kind: "organizationId", organizationId });
      return visible ? resolveOrganization(visible, ctx, info) : null;
    },
  },

  Application: {
    __resolveReference: (reference, ctx, info) => {
      const claims = requireAdminContext(ctx, true);
      const organizationId = claims.organizationId!;
      if (!canReadApplications(claims, organizationId)) {
        return null;
      }
      let id: string;
      try {
        id = z.uuid().parse(organizationGlobalId(reference.id, GlobalIdEntity.Application));
      } catch {
        return null;
      }
      // Never take an organization or an authorization decision from the representation.
      return ApplicationResolver.load(
        { id, organizationId, applicationsReadAuthorized: true },
        parseGraphqlInfo(info),
        ctx,
      ) as Promise<Application | null>;
    },
  },

  Project: {
    __resolveReference: async (ref, ctx, info) => {
      const organizationId = ctx.adminContext?.organizationId;
      if (!organizationId) {
        return null;
      }
      const id = decodeProjectArgument(ref.id, GlobalIdEntity.Project);
      if (!id) {
        return null;
      }
      const resolver = authorizeAdminContext(ctx.adminContext, {
        organizationId,
        domain: "org",
        resource: "org.projects",
        action: "read",
      })
        ? ProjectOrganizationResolver
        : ProjectResolver;
      return resolver.load(
        { id, organizationId },
        parseGraphqlInfo(info),
        ctx,
      ) as Promise<Project | null>;
    },
  },

  // Membership federation reference resolver
  Membership: {
    __resolveReference: async (
      reference: { __typename: "Membership"; domain: string; organizationId: string },
      ctx: ServiceContext,
      info: GraphQLResolveInfo,
    ) => {
      const fieldInfo = parseGraphqlInfo(info);
      return MembershipResolver.load(
        {
          domain: reference.domain as Domain,
          organizationId: reference.organizationId,
        },
        fieldInfo,
        ctx,
      );
    },
  },

  // Role federation reference resolver
  // Note: Role uses composite key (organizationId, domain, name) internally,
  // but federation @key is just "id". Role resolver needs to be updated
  // to support loading by ID for federation to work.
  Role: {
    __resolveReference: async (_reference, _ctx, _info) => {
      // TODO: Implement role loading by ID for federation
      // The RoleResolver currently requires {organizationId, domain, name}
      // but federation only provides {id}
      throw new Error("Role federation reference resolver not implemented");
    },
  },
};
