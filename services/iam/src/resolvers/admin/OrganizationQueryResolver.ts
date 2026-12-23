import { organizationGlobalId } from "./organizationGlobalId.js";
import { checkWhereLimits } from "@zaytra/drizzle-query";
import { z } from "zod";
import { GraphQLError } from "graphql";
import type { ServiceContext } from "../../context/types.js";
import type { TenantSelector } from "../../authorization/authorizationSnapshot.js";
import { slugSchema } from "../../authorization/organizationInput.js";
import { GlobalIdEntity, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type { OrganizationRelayInput } from "../../repositories/organization/OrganizationRepository.js";

import type {
  OrganizationWhereInput,
  QueryOrganizationArgs,
  QueryOrganizationsArgs,
} from "../../api/graphql-admin/generated/types.js";

export class OrganizationQueryResolver extends IAMType<Record<string, never>> {
  async ownershipOffers() {
    const user = this.$ctx.adminContext?.user.id;
    if (!user) {
      throw Error("UNAUTHORIZED");
    }
    return (await this.$ctx.kernel.repository.organization.ownershipOffers(user)).map((row) => ({
      ...row,
      id: encodeGlobalIdByType(
        row.id,
        row.kind === "INVITATION" ? "OwnerInvitation" : "OwnershipProposal",
      ),
    }));
  }
  async organization({ by }: QueryOrganizationArgs) {
    const { id, name } = by;
    if (Object.keys(by).length !== 1 || !(id || name)) {
      throw new GraphQLError("Supply exactly one non-empty organization key", {
        extensions: { code: "BAD_USER_INPUT" },
      });
    }
    if (name != null) {
      if (!slugSchema.safeParse(name).success) {
        throw new GraphQLError("Invalid organization name", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }
      return this.visibleOrganization({ kind: "organizationName", organizationName: name });
    }
    let organizationId: string;
    try {
      organizationId = z.uuid().parse(organizationGlobalId(id!, GlobalIdEntity.Organization));
    } catch {
      throw new GraphQLError("Invalid organization ID", { extensions: { code: "INVALID_ID" } });
    }
    return this.visibleOrganization({ kind: "organizationId", organizationId });
  }

  private async visibleOrganization(tenant: TenantSelector) {
    const id = await visibleOrganizationId(this.$ctx, tenant);
    return id ? this.resolvers.organization(id) : null;
  }

  /**
   * Get all organizations the current user has access to with cursor pagination.
   * Returns empty connection if user is not authenticated.
   */
  organizations(args: QueryOrganizationsArgs = {}) {
    const { currentUser } = this.$ctx;

    if (args.where && checkWhereLimits(args.where)) {
      throw new GraphQLError("Organization filter is too complex", {
        extensions: { code: "BAD_USER_INPUT" },
      });
    }
    const input: OrganizationRelayInput = {
      userId: currentUser?.sessionId ? currentUser.id : "",
      first: args.first ?? undefined,
      after: args.after ?? undefined,
      last: args.last ?? undefined,
      before: args.before ?? undefined,
      where: organizationWhere(args.where),
      orderBy: args.orderBy ?? undefined,
    };

    return this.resolvers.organizationConnection(input);
  }
}

/** The root lookup and the federated entity use the same membership snapshot. */
export async function visibleOrganizationId(context: ServiceContext, tenant: TenantSelector) {
  const { currentUser, kernel } = context;
  if (!currentUser?.id || !currentUser.sessionId) {
    return null;
  }
  const state = await kernel.repository.authorization.readCurrent({
    tenant,
    pairs: [{ userId: currentUser.id, domain: "org" }],
  });
  if (state.kind !== "ready") {
    return null;
  }
  const actor = state.snapshot.subjects.find((s) => s.userId === currentUser.id);
  if (!actor?.membership) {
    return null;
  }
  return state.snapshot.organizationId;
}

function organizationWhere(where?: OrganizationWhereInput | null): OrganizationRelayInput["where"] {
  if (!where) {
    return undefined;
  }
  const { _and, _or, _not, id, ...fields } = where;
  const decode = (value: string) => {
    try {
      return z.uuid().parse(organizationGlobalId(value, GlobalIdEntity.Organization));
    } catch {
      throw new GraphQLError("Invalid organization ID filter", {
        extensions: { code: "INVALID_ID" },
      });
    }
  };
  return {
    ...fields,
    _and: _and?.map((term) => organizationWhere(term)!),
    _or: _or?.map((term) => organizationWhere(term)!),
    _not: organizationWhere(_not),
    id: id
      ? {
          ...id,
          _eq: id._eq == null ? undefined : decode(id._eq),
          _neq: id._neq == null ? undefined : decode(id._neq),
          _in: id._in?.map(decode),
          _notIn: id._notIn?.map(decode),
        }
      : undefined,
  };
}
