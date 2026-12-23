import { Cacheable, InvalidationScope, iamTags, type CacheableOptions } from "@zaytra/cache";
import { memberBudget } from "./capacity.js";
import { memberQuery } from "../../cache/queries.js";
import { type MembershipRef } from "../../authorization/accessScope.js";
import { rosterCursor, type rosterPage } from "./roster.js";
import { asc, desc, eq, and, count, sql } from "drizzle-orm";
import { ReadOnly } from "@zaytra/service-runtime";
import {
  organization,
  organizationMember,
  type OrganizationMember,
} from "../models/authorization.js";
import { inReadyOrganization, readyOrganization } from "./organizationReadiness.js";
import {
  OrganizationChildRepository,
  pendingOrganization,
  one,
} from "./OrganizationChildRepository.js";
function membershipKey(ref: MembershipRef) {
  return and(
    eq(organizationMember.organizationId, ref.organizationId),
    eq(organizationMember.id, ref.membershipId),
    eq(organizationMember.userId, ref.userId),
  );
}

export class MembershipRepository extends OrganizationChildRepository {
  /** Only the initial organization transaction can create an owner. */
  async addOwner(input: { organizationId: string; userId: string }): Promise<OrganizationMember> {
    this.requireTransaction();
    const { organizationId, userId } = input;
    const [pending] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), pendingOrganization))
      .for("update");
    if (!pending) {
      throw new Error("Initial ownership requires a pending organization");
    }
    const member = one(
      await this.connection
        .insert(organizationMember)
        .values({ id: sql`uuidv7()`, organizationId, userId, isOwner: true })
        .returning(),
    );
    InvalidationScope.touch(iamTags.org(member.organizationId));
    return member;
  }

  lockSeats(organizationId: string) {
    this.requireTransaction();
    return memberBudget(this.connection, organizationId);
  }

  async addMemberIfAbsent(input: {
    organizationId: string;
    userId: string;
    invitedBy: string;
  }): Promise<OrganizationMember | null> {
    this.requireTransaction();
    const { organizationId, userId, invitedBy } = input;
    if (!(await this.lockReadyParent(organizationId))) {
      return null;
    }
    const [member] = await this.connection
      .insert(organizationMember)
      .values({ id: sql`uuidv7()`, organizationId, userId, invitedBy, isOwner: false })
      .onConflictDoNothing({
        target: [organizationMember.organizationId, organizationMember.userId],
      })
      .returning();
    if (member) {
      InvalidationScope.touch(iamTags.org(member.organizationId));
    }
    return member ?? null;
  }

  /**
   * Find organization member
   */
  @ReadOnly()
  @Cacheable(memberQuery, (organizationId: string, userId: string) => ({ organizationId, userId }))
  async findMember(
    organizationId: string,
    userId: string,
    _options?: CacheableOptions,
  ): Promise<OrganizationMember | null> {
    const [result] = await this.connection
      .select({ member: organizationMember })
      .from(organizationMember)
      .innerJoin(
        organization,
        and(eq(organization.id, organizationMember.organizationId), readyOrganization),
      )
      .where(
        and(
          eq(organizationMember.organizationId, organizationId),
          eq(organizationMember.userId, userId),
        ),
      );

    return result?.member ?? null;
  }

  /**
   * Get all members of an organization
   */
  @ReadOnly()
  async getMembers(organizationId: string): Promise<OrganizationMember[]> {
    return this.connection
      .select()
      .from(organizationMember)
      .where(inReadyOrganization(organizationMember.organizationId, organizationId));
  }

  async roster({ organizationId, size, backward, bound }: ReturnType<typeof rosterPage>) {
    this.requireTransaction();
    const m = organizationMember;
    const order = backward ? desc : asc;
    const scope = eq(m.organizationId, organizationId);
    const key = sql`(${m.createdAt}, ${m.id})`;
    const position = bound && sql`(${bound.timestamp}::timestamptz, ${bound.id}::uuid)`;
    const seek = position && (backward ? sql`${key} < ${position}` : sql`${key} > ${position}`);
    const rows = await this.connection
      .select({
        id: m.id,
        userId: m.userId,
        organizationId: m.organizationId,
        isOwner: m.isOwner,
        timestamp: sql<string>`to_char(${m.createdAt} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(m)
      .where(and(scope, seek))
      .orderBy(order(m.createdAt), order(m.id))
      .limit(size + 1);
    const [stats] = await this.connection
      .select({
        total: count(),
        opposite: position
          ? sql<boolean>`coalesce(bool_or(${backward ? sql`${key} >= ${position}` : sql`${key} <= ${position}`}), false)`
          : sql<boolean>`false`,
      })
      .from(m)
      .where(scope);
    const more = rows.length > size;
    const page = rows.slice(0, size);
    if (backward) {
      page.reverse();
    }
    const edges = page.map((node) => ({
      node,
      cursor: rosterCursor(organizationId, node.timestamp, node.id),
    }));
    return {
      edges,
      totalCount: stats.total,
      pageInfo: {
        hasPreviousPage: backward ? more : stats.opposite,
        hasNextPage: backward ? stats.opposite : more,
        startCursor: edges[0]?.cursor ?? null,
        endCursor: edges.at(-1)?.cursor ?? null,
      },
    };
  }

  async removeMember(ref: MembershipRef): Promise<boolean> {
    if (!(await this.lockReadyParent(ref.organizationId))) {
      return false;
    }
    const [member] = await this.connection
      .delete(organizationMember)
      .where(
        and(
          inReadyOrganization(organizationMember.organizationId, ref.organizationId),
          membershipKey(ref),
          eq(organizationMember.isOwner, false),
        ),
      )
      .returning({ organizationId: organizationMember.organizationId });
    if (!member) {
      return false;
    }
    InvalidationScope.touch(iamTags.org(member.organizationId));
    return true;
  }

  /**
   * Find the owner of an organization
   */
  @ReadOnly()
  async findOwner(organizationId: string): Promise<OrganizationMember | null> {
    const [result] = await this.connection
      .select()
      .from(organizationMember)
      .where(
        and(
          inReadyOrganization(organizationMember.organizationId, organizationId),
          eq(organizationMember.isOwner, true),
        ),
      );

    return result ?? null;
  }

  /**
   * Check if user is owner of organization
   */
  @ReadOnly()
  async isOwner(organizationId: string, userId: string): Promise<boolean> {
    const member = await this.findMember(organizationId, userId);
    return member?.isOwner ?? false;
  }

  async transferOwnership(from: MembershipRef, to: MembershipRef): Promise<void> {
    this.requireTransaction();
    if (from.organizationId !== to.organizationId || from.userId === to.userId) {
      throw new Error("Invalid ownership transfer");
    }
    await this.requireReadyParent(from.organizationId);
    const now = new Date();
    const setOwnership = async (member: MembershipRef, isOwner: boolean) => {
      one(
        await this.connection
          .update(organizationMember)
          .set({ isOwner, updatedAt: now })
          .where(
            and(
              inReadyOrganization(organizationMember.organizationId, from.organizationId),
              membershipKey(member),
              eq(organizationMember.isOwner, !isOwner),
            ),
          )
          .returning({ id: organizationMember.id }),
      );
    };
    await setOwnership(from, false);
    await setOwnership(to, true);
    InvalidationScope.touch(iamTags.org(from.organizationId));
  }
}
