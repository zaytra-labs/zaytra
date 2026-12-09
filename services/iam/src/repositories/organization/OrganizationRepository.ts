import {
  Cacheable,
  Invalidates,
  InvalidationScope,
  iamTags,
  type CacheableOptions,
} from "@zaytra/cache";
import { memberQuery } from "../../cache/queries.js";
import { eq, and, isNull, count, or, inArray } from "drizzle-orm";
import { Transactional, ReadOnly } from "@zaytra/service-runtime";
import {
  application,
  organization,
  organizationMember,
  userRole,
  role,
  type Organization,
  type OrganizationMember,
  type UserRole,
  type Role,
} from "../models/authorization.js";
import { BaseRepository } from "../BaseRepository.js";

// ============================================================================
// Connection Types
// ============================================================================

export interface OrganizationRelayInput {
  userId: string;
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: Record<string, unknown> | null;
  orderBy?: Array<{ field: string; direction: "asc" | "desc" }> | null;
}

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

export interface AddMemberInput {
  organizationId: string;
  userId: string;
  invitedBy?: string;
  /** Set to true for organization creator (owner) */
  isOwner?: boolean;
}

// ============================================================================
// Repository
// ============================================================================

/**
 * Repository for organization management.
 * Handles CRUD operations for organizations and organization members.
 */
export class OrganizationRepository extends BaseRepository {
  /**
   * Create a new organization
   */
  @Transactional()
  @Invalidates(({ args }: { args: [OrganizationCreateInput]; result: unknown }) => [
    iamTags.org(args[0].id),
  ])
  async create(input: OrganizationCreateInput): Promise<OrganizationCreateResult> {
    const { id, name, displayName } = input;

    try {
      // Check if name already exists
      const existing = await this.findByName(name);
      if (existing) {
        return {
          success: false,
          organization: null,
          error: "Organization with this name already exists",
        };
      }

      const [result] = await this.connection
        .insert(organization)
        .values({
          id,
          name,
          displayName,
        })
        .returning();

      return {
        success: true,
        organization: result,
      };
    } catch (error) {
      throw error;
    }
  }

  /**
   * Find organization by ID
   */
  @ReadOnly()
  async findById(id: string): Promise<Organization | null> {
    const [result] = await this.connection
      .select()
      .from(organization)
      .where(and(eq(organization.id, id), isNull(organization.deletedAt)));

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
      .where(and(eq(organization.name, name), isNull(organization.deletedAt)));

    return result ?? null;
  }

  /**
   * Update organization
   */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async update(
    id: string,
    updates: { name?: string; displayName?: string; logoId?: string | null },
  ): Promise<Organization | null> {
    const [result] = await this.connection
      .update(organization)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(organization.id, id), isNull(organization.deletedAt)))
      .returning();

    return result ?? null;
  }

  /**
   * Soft delete organization
   */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async delete(id: string): Promise<boolean> {
    const now = new Date();
    const applicationNow = now.toISOString();
    const result = await this.connection
      .update(organization)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(organization.id, id), isNull(organization.deletedAt)))
      .returning({ id: organization.id });

    if (result.length === 0) {
      return false;
    }

    await this.connection
      .update(application)
      .set({ deletedAt: applicationNow, updatedAt: applicationNow })
      .where(and(eq(application.organizationId, id), isNull(application.deletedAt)));

    return true;
  }

  // ============================================================================
  // Organization Members
  // ============================================================================

  /**
   * Add a member to organization
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async addMember(input: AddMemberInput): Promise<OrganizationMember> {
    const { organizationId, userId, invitedBy, isOwner = false } = input;

    const [result] = await this.connection
      .insert(organizationMember)
      .values({
        organizationId,
        userId,
        invitedBy,
        isOwner,
      })
      .returning();

    return result;
  }

  /** Add a member unless the organization/user membership already exists. */
  @Transactional()
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async addMemberIfAbsent(input: AddMemberInput): Promise<OrganizationMember | null> {
    const { organizationId, userId, invitedBy, isOwner = false } = input;
    const [result] = await this.connection
      .insert(organizationMember)
      .values({ organizationId, userId, invitedBy, isOwner })
      .onConflictDoNothing({
        target: [organizationMember.organizationId, organizationMember.userId],
      })
      .returning();

    return result ?? null;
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
        and(eq(organization.id, organizationMember.organizationId), isNull(organization.deletedAt)),
      )
      .where(
        and(
          eq(organizationMember.organizationId, organizationId),
          eq(organizationMember.userId, userId),
        ),
      );

    return result?.member ?? null;
  }

  /** Lock membership to serialize domain assignment creation for one user. */
  @Transactional()
  async findMemberForUpdate(
    organizationId: string,
    userId: string,
  ): Promise<OrganizationMember | null> {
    const [result] = await this.connection
      .select()
      .from(organizationMember)
      .where(
        and(
          eq(organizationMember.organizationId, organizationId),
          eq(organizationMember.userId, userId),
        ),
      )
      .for("update");

    return result ?? null;
  }

  /**
   * Get all members of an organization
   */
  @ReadOnly()
  async getMembers(organizationId: string): Promise<OrganizationMember[]> {
    return this.connection
      .select()
      .from(organizationMember)
      .where(eq(organizationMember.organizationId, organizationId));
  }

  /**
   * Remove member from organization
   */
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async removeMember(organizationId: string, userId: string): Promise<boolean> {
    const result = await this.connection
      .delete(organizationMember)
      .where(
        and(
          eq(organizationMember.organizationId, organizationId),
          eq(organizationMember.userId, userId),
        ),
      )
      .returning({ id: organizationMember.id });

    return result.length > 0;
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
          eq(organizationMember.organizationId, organizationId),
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

  /**
   * Transfer ownership to another member
   * - New owner must be an existing member
   * - Previous owner loses isOwner flag but keeps membership
   */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async transferOwnership(
    organizationId: string,
    newOwnerId: string,
  ): Promise<{ success: boolean; error?: string }> {
    // Find current owner
    const currentOwner = await this.findOwner(organizationId);
    if (!currentOwner) {
      return { success: false, error: "Organization has no owner" };
    }

    // Find new owner member
    const newOwnerMember = await this.findMember(organizationId, newOwnerId);
    if (!newOwnerMember) {
      return {
        success: false,
        error: "New owner must be a member of the organization",
      };
    }

    // Remove owner flag from current owner
    await this.connection
      .update(organizationMember)
      .set({ isOwner: false, updatedAt: new Date() })
      .where(eq(organizationMember.id, currentOwner.id));

    // Set owner flag on new owner
    await this.connection
      .update(organizationMember)
      .set({ isOwner: true, updatedAt: new Date() })
      .where(eq(organizationMember.id, newOwnerMember.id));

    return { success: true };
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
      .where(and(eq(organizationMember.userId, userId), isNull(organization.deletedAt)));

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
      .where(and(eq(organizationMember.userId, userId), isNull(organization.deletedAt)));

    return result?.count ?? 0;
  }

  /**
   * Get paginated organizations with cursor-based pagination.
   * Only returns organizations where the user is a member.
   *
   * Simple offset-based pagination for now (cursor encoding can be added later).
   */
  @ReadOnly()
  async getConnection(args: OrganizationRelayInput): Promise<OrganizationConnectionResult> {
    const { userId, first, after, last, before } = args;

    // Return empty for unauthenticated users (empty userId)
    if (!userId) {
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

    // Get user's organizations
    const userOrgs = await this.getUserOrganizations(userId);
    const totalCount = userOrgs.length;

    // If user has no organizations, return empty connection
    if (totalCount === 0) {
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

    // Simple pagination logic
    const limit = first ?? last ?? 20;
    let startIndex = 0;

    if (after) {
      // Find index after the cursor
      const afterIndex = userOrgs.findIndex((org) => org.id === after);
      if (afterIndex !== -1) {
        startIndex = afterIndex + 1;
      }
    } else if (before) {
      // Find index before the cursor
      const beforeIndex = userOrgs.findIndex((org) => org.id === before);
      if (beforeIndex !== -1) {
        startIndex = Math.max(0, beforeIndex - limit);
      }
    }

    const slicedOrgs = userOrgs.slice(startIndex, startIndex + limit);

    const edges = slicedOrgs.map((org) => ({
      cursor: org.id,
      nodeId: org.id,
    }));

    const hasNextPage = startIndex + limit < totalCount;
    const hasPreviousPage = startIndex > 0;

    return {
      edges,
      pageInfo: {
        hasNextPage,
        hasPreviousPage,
        startCursor: edges[0]?.cursor ?? null,
        endCursor: edges[edges.length - 1]?.cursor ?? null,
      },
      totalCount,
    };
  }

  // ============================================================================
  // User Roles
  // ============================================================================

  /**
   * Find user role assignment by organization, user and domain
   */
  @ReadOnly()
  async findAssignedRole(
    organizationId: string,
    userId: string,
    domain: string,
  ): Promise<Role | null> {
    const [row] = await this.connection
      .select({ role })
      .from(userRole)
      .innerJoin(
        role,
        and(eq(role.id, userRole.roleId), eq(role.organizationId, userRole.organizationId)),
      )
      .where(
        and(
          eq(userRole.organizationId, organizationId),
          eq(userRole.userId, userId),
          eq(userRole.domain, domain),
          eq(role.domain, domain),
        ),
      )
      .limit(1);
    return row?.role ?? null;
  }

  @ReadOnly()
  async findUserRole(
    organizationId: string,
    userId: string,
    domain: string,
  ): Promise<UserRole | null> {
    const [result] = await this.connection
      .select()
      .from(userRole)
      .where(
        and(
          eq(userRole.organizationId, organizationId),
          eq(userRole.userId, userId),
          eq(userRole.domain, domain),
        ),
      );

    return result ?? null;
  }

  /** Lock one domain assignment while its role is being replaced or deleted. */
  @Transactional()
  async findUserRoleForUpdate(
    organizationId: string,
    userId: string,
    domain: string,
  ): Promise<UserRole | null> {
    const [result] = await this.connection
      .select()
      .from(userRole)
      .where(
        and(
          eq(userRole.organizationId, organizationId),
          eq(userRole.userId, userId),
          eq(userRole.domain, domain),
        ),
      )
      .for("update");

    return result ?? null;
  }

  /** Count assignments for one role after its role row has been locked by the caller. */
  @Transactional()
  async countUserRolesByRoleId(organizationId: string, roleId: string): Promise<number> {
    const [result] = await this.connection
      .select({ value: count() })
      .from(userRole)
      .where(and(eq(userRole.organizationId, organizationId), eq(userRole.roleId, roleId)));

    return result?.value ?? 0;
  }

  /**
   * Get all user roles for a domain
   */
  @ReadOnly()
  async getUserRolesByDomain(organizationId: string, domain: string): Promise<UserRole[]> {
    return this.connection
      .select()
      .from(userRole)
      .where(and(eq(userRole.organizationId, organizationId), eq(userRole.domain, domain)));
  }

  /**
   * Create a user role assignment
   */
  @Transactional()
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async createUserRole(input: {
    organizationId: string;
    userId: string;
    roleId: string;
    domain: string;
    grantedBy?: string;
  }): Promise<UserRole> {
    const [result] = await this.connection
      .insert(userRole)
      .values({
        organizationId: input.organizationId,
        userId: input.userId,
        roleId: input.roleId,
        domain: input.domain,
        grantedBy: input.grantedBy,
      })
      .returning();

    return result;
  }

  /**
   * Update user role assignment
   */
  @Transactional()
  async updateUserRole(userRoleId: string, newRoleId: string): Promise<UserRole | null> {
    if (!InvalidationScope.active()) throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    const [assignment] = await this.connection
      .select({ organizationId: userRole.organizationId })
      .from(userRole)
      .where(eq(userRole.id, userRoleId))
      .for("update");
    if (assignment) InvalidationScope.touch(iamTags.org(assignment.organizationId));
    const [result] = await this.connection
      .update(userRole)
      .set({ roleId: newRoleId })
      .where(eq(userRole.id, userRoleId))
      .returning();

    return result ?? null;
  }

  /**
   * Delete user role assignment
   */
  @Transactional()
  async deleteUserRole(userRoleId: string): Promise<boolean> {
    if (!InvalidationScope.active()) throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    const [assignment] = await this.connection
      .select({ organizationId: userRole.organizationId })
      .from(userRole)
      .where(eq(userRole.id, userRoleId))
      .for("update");
    if (assignment) InvalidationScope.touch(iamTags.org(assignment.organizationId));
    const result = await this.connection
      .delete(userRole)
      .where(eq(userRole.id, userRoleId))
      .returning({ id: userRole.id });

    return result.length > 0;
  }

  /** Delete every assignment referencing one role inside the exact tenant. */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async deleteUserRolesByRoleId(organizationId: string, roleId: string): Promise<string[]> {
    const deleted = await this.connection
      .delete(userRole)
      .where(and(eq(userRole.organizationId, organizationId), eq(userRole.roleId, roleId)))
      .returning({ userId: userRole.userId });
    return deleted.map(({ userId }) => userId);
  }

  // ============================================================================
  // Roles
  // ============================================================================

  /**
   * Create a new role
   */
  @Transactional()
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async createRole(input: {
    organizationId: string;
    domain: string;
    name: string;
    displayName?: string;
    description?: string;
    isSystem?: boolean;
  }): Promise<Role> {
    const [result] = await this.connection
      .insert(role)
      .values({
        organizationId: input.organizationId,
        domain: input.domain,
        name: input.name,
        displayName: input.displayName,
        description: input.description,
        isSystem: input.isSystem ?? false,
      })
      .returning();

    return result;
  }

  /** Create a role unless its tenant/domain/name identity already exists. */
  @Transactional()
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async createRoleIfAbsent(input: {
    organizationId: string;
    domain: string;
    name: string;
    displayName?: string;
    description?: string;
    isSystem?: boolean;
  }): Promise<Role | null> {
    const [result] = await this.connection
      .insert(role)
      .values({
        organizationId: input.organizationId,
        domain: input.domain,
        name: input.name,
        displayName: input.displayName,
        description: input.description,
        isSystem: input.isSystem ?? false,
      })
      .onConflictDoNothing({ target: [role.organizationId, role.domain, role.name] })
      .returning();

    return result ?? null;
  }

  /**
   * Create multiple roles
   */
  @Transactional()
  @Invalidates(({ args }: { args: [Array<{ organizationId: string }>]; result: unknown }) =>
    args[0].map((input) => iamTags.org(input.organizationId)),
  )
  async createRoles(
    inputs: Array<{
      organizationId: string;
      domain: string;
      name: string;
      displayName?: string;
      description?: string;
      isSystem?: boolean;
    }>,
  ): Promise<Role[]> {
    if (inputs.length === 0) {
      return [];
    }

    return this.connection
      .insert(role)
      .values(
        inputs.map((input) => ({
          organizationId: input.organizationId,
          domain: input.domain,
          name: input.name,
          displayName: input.displayName,
          description: input.description,
          isSystem: input.isSystem ?? false,
        })),
      )
      .returning();
  }

  /**
   * Find role by organization, domain and name
   */
  @ReadOnly()
  async findRole(organizationId: string, domain: string, name: string): Promise<Role | null> {
    const [result] = await this.connection
      .select()
      .from(role)
      .where(
        and(eq(role.organizationId, organizationId), eq(role.domain, domain), eq(role.name, name)),
      );

    return result ?? null;
  }

  /**
   * Get all roles for a domain
   */
  @ReadOnly()
  async getRolesByDomain(organizationId: string, domain: string): Promise<Role[]> {
    return this.connection
      .select()
      .from(role)
      .where(and(eq(role.organizationId, organizationId), eq(role.domain, domain)));
  }

  /**
   * Find role by ID
   */
  @ReadOnly()
  async findRoleById(organizationId: string, roleId: string): Promise<Role | null> {
    const [result] = await this.connection
      .select()
      .from(role)
      .where(and(eq(role.organizationId, organizationId), eq(role.id, roleId)));

    return result ?? null;
  }

  /** Lock one role for assignment/update/delete serialization. */
  @Transactional()
  async findRoleByIdForUpdate(organizationId: string, roleId: string): Promise<Role | null> {
    const [result] = await this.connection
      .select()
      .from(role)
      .where(and(eq(role.organizationId, organizationId), eq(role.id, roleId)))
      .for("update");

    return result ?? null;
  }

  /** Lock one role identity for assignment/delete serialization. */
  @Transactional()
  async findRoleForUpdate(
    organizationId: string,
    domain: string,
    name: string,
  ): Promise<Role | null> {
    const [result] = await this.connection
      .select()
      .from(role)
      .where(
        and(eq(role.organizationId, organizationId), eq(role.domain, domain), eq(role.name, name)),
      )
      .for("update");

    return result ?? null;
  }

  /** Lock current and target roles in stable order before replacing an assignment. */
  @Transactional()
  async findRolesForAssignmentUpdate(
    organizationId: string,
    domain: string,
    targetRoleName: string,
    currentRoleId: string,
  ): Promise<Role[]> {
    return this.connection
      .select()
      .from(role)
      .where(
        and(
          eq(role.organizationId, organizationId),
          or(
            eq(role.id, currentRoleId),
            and(eq(role.domain, domain), eq(role.name, targetRoleName)),
          ),
        ),
      )
      .orderBy(role.id)
      .for("update");
  }

  /** Lock role rows in stable order while validating the actor's live delegation authority. */
  @Transactional()
  async findRolesByIdsForUpdate(
    organizationId: string,
    roleIds: readonly string[],
  ): Promise<Role[]> {
    const uniqueRoleIds = [...new Set(roleIds)].sort();
    if (uniqueRoleIds.length === 0) {
      return [];
    }

    return this.connection
      .select()
      .from(role)
      .where(and(eq(role.organizationId, organizationId), inArray(role.id, uniqueRoleIds)))
      .orderBy(role.id)
      .for("update");
  }

  /**
   * Update role
   */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async updateRole(
    organizationId: string,
    roleId: string,
    updates: {
      displayName?: string;
      description?: string;
    },
  ): Promise<Role | null> {
    const [result] = await this.connection
      .update(role)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(role.organizationId, organizationId), eq(role.id, roleId)))
      .returning();

    return result ?? null;
  }

  /**
   * Delete role
   */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async deleteRole(organizationId: string, roleId: string): Promise<{ name: string } | null> {
    const [result] = await this.connection
      .delete(role)
      .where(and(eq(role.organizationId, organizationId), eq(role.id, roleId)))
      .returning({ name: role.name });

    return result ?? null;
  }

  /** Idempotently removes every role and assignment owned by a project domain. */
  @Transactional()
  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.org(args[0]),
  ])
  async deleteRolesByDomain(organizationId: string, domain: string): Promise<void> {
    await this.connection
      .delete(role)
      .where(and(eq(role.organizationId, organizationId), eq(role.domain, domain)));
  }
}
