import { acceptance } from "./ownership.js";
import { Invalidates, InvalidationScope, iamTags } from "@zaytra/cache";
import { createQuery, createRelayQuery, type InferRelayInput } from "@zaytra/drizzle-query";
import { authRealm, user as platformIdentity } from "../models/auth.js";
import { prepareRealmClosure } from "../auth-session/lockSessions.js";
import { sql, eq, and, isNull, count, inArray } from "drizzle-orm";
import { Transactional, ReadOnly } from "@zaytra/service-runtime";
import {
  application,
  organization,
  organizationMember,
  type Organization,
} from "../models/authorization.js";
import { BaseRepository } from "../BaseRepository.js";
import { readyOrganization } from "./organizationReadiness.js";
import { pendingOrganization, one } from "./OrganizationChildRepository.js";
// ============================================================================
// Connection Types
// ============================================================================

const identityQuery = createQuery(platformIdentity);
const membershipQuery = createQuery(organizationMember);
export const organizationRelayQuery = createRelayQuery(
  createQuery(organization).include(["id"]).maxLimit(100),
  { name: "iam.organization", tieBreaker: "id" },
);

type PageInput = InferRelayInput<typeof organizationRelayQuery>;
export type OrganizationRelayInput = Pick<
  PageInput,
  "first" | "after" | "last" | "before" | "where" | "orderBy"
> & {
  userId: string;
};

export interface OrganizationConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  totalCount: number;
}

// ============================================================================
// Types
// ============================================================================

export interface OrganizationCreateInput {
  profileCode?: string;
  provisionId?: string;
  /** Durable ID allocated before the transactional create step. */
  id: string;
  /** URL-friendly identifier (e.g., "my-org") */
  name: string;
  /** Human-readable display name (e.g., "My Organization") */
  displayName: string;
}

export interface OrganizationCreateResult {
  success: boolean;
  organization: Organization | null;
  error?: string;
}

// ============================================================================
// Repository
// ============================================================================

/**
 * Repository for organization management.
 * Owns organization identity, lifecycle and listing.
 */
export class OrganizationRepository extends BaseRepository {
  /**
   * Create a new organization
   */
  @Transactional()
  @Invalidates(
    ({ result }: { args: [OrganizationCreateInput]; result: OrganizationCreateResult }) =>
      result.organization ? [iamTags.org(result.organization.id)] : [],
  )
  async create(input: OrganizationCreateInput): Promise<OrganizationCreateResult> {
    const { id, name, displayName } = input;

    // The unique index also reserves names of pending and soft-deleted organizations.
    const [result] = await this.connection
      .insert(organization)
      .values({
        id,
        provisioning: true,
        lifecycleState: "PROVISIONING",
        provisionId: input.provisionId ?? id,
        initialProfile: input.profileCode ?? "free",
        name,
        displayName,
      })
      .onConflictDoNothing({
        target: organization.name,
        where: sql`lifecycle_state <> 'CANCELLED'`,
      })
      .returning();
    if (!result) {
      return {
        success: false,
        organization: null,
        error: "Organization with this name already exists",
      };
    }

    return {
      success: true,
      organization: result,
    };
  }

  @ReadOnly()
  async ownershipOffers(user: string) {
    return (
      await this.connection.execute<{
        id: string;
        kind: string;
        displayName: string;
        handle: string;
      }>(sql`select i.id,handle,display_name as "displayName",'INVITATION' kind from iam.owner_invitation i join iam.platform_identity u on lower(i.email)=lower(u.email) where u.id=${user} and u.email_verified and u.status='active' and not u.synthetic_email and accepted_by is null and expires_at>now()
 union all select p.id,o.name,o.display_name,'TRANSFER' from iam.transfer_proposal p join iam.organization o on p.organization_id=o.id join iam.organization_member m on m.organization_id=o.id and m.user_id=p.recipient where p.recipient=${user} and not p.closed and o.deleted_at is null and o.lifecycle_state='ACTIVE' and not o.suspended AND NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance) order by handle,id`)
    ).rows;
  }

  @ReadOnly()
  async findByIds(ids: readonly string[]): Promise<Map<string, Organization>> {
    if (!ids.length) {
      return new Map();
    }
    const rows = await this.connection
      .select()
      .from(organization)
      .where(and(inArray(organization.id, [...new Set(ids)]), readyOrganization));
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * Find organization by ID
   */
  @ReadOnly()
  async findById(id: string): Promise<Organization | null> {
    const [result] = await this.connection
      .select()
      .from(organization)
      .where(and(eq(organization.id, id), readyOrganization));

    return result ?? null;
  }

  /**
   * Find organization by name (URL-friendly identifier)
   */
  @ReadOnly()
  async findByName(name: string): Promise<Organization | null> {
    const [result] = await this.connection
      .select()
      .from(organization)
      .where(and(eq(organization.name, name), readyOrganization));

    return result ?? null;
  }

  @Transactional()
  async update(
    id: string,
    updates: {
      name?: string;
      displayName?: string;
      logoId?: string | null;
      logoAttachmentId?: string | null;
    },
  ): Promise<Organization | null> {
    const [current] = await this.connection
      .select()
      .from(organization)
      .where(and(eq(organization.id, id), readyOrganization))
      .for("update");
    if (!current) {
      return null;
    }
    const { name, displayName, logoId } = updates;
    if (
      (name === undefined || name === current.name) &&
      (displayName === undefined || displayName === current.displayName) &&
      (logoId === undefined || logoId === current.logoId)
    ) {
      return current;
    }
    const updated = one(
      await this.connection
        .update(organization)
        .set({
          name,
          displayName,
          logoId,
          logoAttachmentId: updates.logoAttachmentId,
          updatedAt: new Date(),
        })
        .where(and(eq(organization.id, id), readyOrganization))
        .returning(),
    );
    InvalidationScope.touch(iamTags.org(updated.id));
    return updated;
  }

  @Transactional()
  @Invalidates(({ args, result }: { args: [string]; result: Organization | null }) =>
    result ? [iamTags.org(args[0])] : [],
  )
  async finishProvisioning(id: string): Promise<Organization | null> {
    const [ready] = await this.connection
      .update(organization)
      .set({ provisioning: false, lifecycleState: "ACTIVE" })
      .where(
        and(
          eq(organization.id, id),
          pendingOrganization,
          eq(organization.lifecycleState, "PROVISIONING"),
        ),
      )
      .returning();
    if (!ready) {
      await this.assertCancellable(id);
      return null;
    }
    return ready;
  }

  async assertCancellable(id: string) {
    this.requireTransaction();
    const [row] = await this.connection
      .select({ pending: organization.provisioning, deleted: organization.deletedAt })
      .from(organization)
      .where(eq(organization.id, id))
      .for("update");
    if (row && !row.deleted && !row.pending) {
      throw new Error("Unbound ready organization");
    }
  }

  @Transactional()
  async cancelProvisioning(id: string): Promise<void> {
    await this.close(id, new Date(), "pending");
  }

  @Transactional()
  async delete(id: string, now = new Date()): Promise<boolean> {
    return this.close(id, now, "ready");
  }

  private async close(id: string, now: Date, state: "ready" | "pending"): Promise<boolean> {
    const applicationNow = now.toISOString();
    const result = await this.connection
      .update(organization)
      .set({
        deletedAt: now,
        updatedAt: now,
        ...(state === "pending" ? { lifecycleState: "CANCELLED" } : {}),
      })
      .where(
        and(
          eq(organization.id, id),
          state === "ready"
            ? and(eq(organization.lifecycleState, "PURGING"), isNull(organization.deletedAt))
            : pendingOrganization,
        ),
      )
      .returning({ id: organization.id, provisionId: organization.provisionId });

    if (result.length === 0) {
      return false;
    }

    await this.invalidateProposals(id);
    if (state === "pending" && result[0]!.provisionId) {
      await this.connection.execute(sql`
        update iam.owner_invitation set accepted_by=null,accepted_provision_id=null
        where accepted_provision_id=${result[0]!.provisionId} and expires_at>clock_timestamp()`);
    }

    // The archive trigger closes grants before deleting sessions. Acquire the same
    // locks as logout first, while policy writers and new sessions wait on the realm.
    const realms = await this.connection
      .select({ id: authRealm.id, enabled: authRealm.enabled })
      .from(authRealm)
      .where(
        inArray(
          authRealm.applicationId,
          this.connection
            .select({ id: application.id })
            .from(application)
            .where(and(eq(application.organizationId, id), isNull(application.deletedAt))),
        ),
      )
      .orderBy(authRealm.id)
      .for("update");
    for (const realm of realms) {
      if (realm.enabled) {
        await prepareRealmClosure(this.connection, realm.id);
      }
      InvalidationScope.touch(iamTags.realm(realm.id));
    }
    await this.connection
      .update(application)
      .set({ deletedAt: applicationNow, updatedAt: applicationNow })
      .where(and(eq(application.organizationId, id), isNull(application.deletedAt)));

    InvalidationScope.touch(iamTags.org(result[0]!.id));
    return true;
  }

  async acceptOwnership(
    instanceId: string,
    id: string,
    proposalId: string,
    user: string,
    session: string,
    locked: boolean,
  ) {
    if (locked) {
      this.requireTransaction();
    }
    return acceptance(this.connection, instanceId, id, proposalId, user, session, locked);
  }
  async invalidateProposals(id: string) {
    this.requireTransaction();
    await this.connection.execute(
      sql`update iam.transfer_proposal set closed=true where organization_id=${id} and not closed`,
    );
  }
  /** Acquire before dependent rows. Read membership and assignments in subsequent statements. */
  async lockForAccessChange(organizationId: string): Promise<boolean> {
    this.requireTransaction();
    const [row] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), readyOrganization))
      .for("update");
    return !!row;
  }

  /**
   * Get all organizations where user is a member
   */
  @ReadOnly()
  async getUserOrganizations(userId: string): Promise<Organization[]> {
    const members = await this.connection
      .select({
        organization: organization,
      })
      .from(organizationMember)
      .innerJoin(organization, eq(organizationMember.organizationId, organization.id))
      .where(and(eq(organizationMember.userId, userId), readyOrganization));

    return members.map((m) => m.organization);
  }

  /**
   * Count organizations where user is a member
   */
  @ReadOnly()
  async countUserOrganizations(userId: string): Promise<number> {
    const [result] = await this.connection
      .select({ count: count() })
      .from(organizationMember)
      .innerJoin(organization, eq(organizationMember.organizationId, organization.id))
      .where(and(eq(organizationMember.userId, userId), readyOrganization));

    return result?.count ?? 0;
  }

  @ReadOnly()
  async getConnection(args: OrganizationRelayInput): Promise<OrganizationConnectionResult> {
    const { userId, orderBy, where, ...pagination } = args;
    const scope: PageInput["scope"] = {
      deletedAt: { _is: null },
      provisioning: { _eq: false },
      lifecycleState: { _eq: "ACTIVE" },
      suspended: { _eq: false },
      _exists: identityQuery.subquery({
        where: { id: { _eq: userId }, status: { _eq: "active" } },
      }),
      id: {
        _in: membershipQuery.subquery({
          select: "organizationId",
          where: { userId: { _eq: userId } },
        }),
      },
    };
    const input: PageInput = {
      ...pagination,
      select: ["id"],
      scope,
      where,
      filters: { userId },
      orderBy: orderBy?.length
        ? orderBy
        : [
            { field: "createdAt", direction: "desc" },
            { field: "id", direction: "asc" },
          ],
    };

    if (
      !userId ||
      (await this.connection.execute(sql`SELECT FROM iam.instance_settings WHERE maintenance`)).rows
        .length
    ) {
      // Validate limits and cursor binding even when the caller can see no rows.
      organizationRelayQuery.getSql(input);
      return {
        edges: [],
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
        totalCount: 0,
      };
    }

    const page = await organizationRelayQuery.execute(this.connection, input);
    const totalCount = await organizationRelayQuery.count(this.connection, { scope, where });
    return {
      edges: page.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
      pageInfo: page.pageInfo,
      totalCount,
    };
  }
}
