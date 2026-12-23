import { snapshotRbacCatalog, type RbacCatalog } from "@zaytra/rbac";
import type { RoleViewKey, RoleView } from "./roleViews.js";
import { groupRoleViews } from "./roleViews.js";
import { project } from "../models/project.js";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import {
  domainOf,
  type AccessScope,
  type AssignmentRef,
  type RoleRef,
} from "../../authorization/accessScope.js";
import { eq, and, isNull, or, inArray, sql } from "drizzle-orm";
import { ReadOnly } from "@zaytra/service-runtime";
import {
  organization,
  rolePermission,
  userRole,
  role,
  type UserRole,
  type Role,
} from "../models/authorization.js";
import { isSystemRole } from "../../casbin/systemRoleGrants.js";
import { inReadyOrganization, readyOrganization } from "./organizationReadiness.js";
import { OrganizationChildRepository, one } from "./OrganizationChildRepository.js";
import type { MembershipRepository } from "./MembershipRepository.js";
import type { Database } from "../../infrastructure/db/database.js";
import type { TransactionManager } from "@zaytra/service-runtime";
type RoleSeed = { name: string; displayName: string; description?: string };
type AssignmentInput = { scope: AccessScope; userId: string; roleId: string; grantedBy: string };

function assignmentKey(ref: AssignmentRef) {
  return and(
    eq(userRole.organizationId, ref.scope.organizationId),
    eq(userRole.domain, domainOf(ref.scope)),
    eq(userRole.userId, ref.userId),
    eq(userRole.id, ref.assignmentId),
  );
}

function roleKey(ref: RoleRef) {
  return and(
    eq(role.organizationId, ref.scope.organizationId),
    eq(role.domain, domainOf(ref.scope)),
    eq(role.id, ref.roleId),
  );
}

export class RoleRepository extends OrganizationChildRepository {
  constructor(
    db: Database,
    tx: TransactionManager<Database>,
    private readonly membership: Pick<MembershipRepository, "addOwner">,
  ) {
    super(db, tx);
  }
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
          inReadyOrganization(userRole.organizationId, organizationId),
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
          inReadyOrganization(userRole.organizationId, organizationId),
          eq(userRole.userId, userId),
          eq(userRole.domain, domain),
        ),
      );

    return result ?? null;
  }

  /** Resolve the exact assignments recorded in a command, including their current role names. */
  @ReadOnly()
  async findAssignmentsByIds(organizationId: string, ids: readonly string[]) {
    if (!ids.length) {
      return [];
    }
    return this.connection
      .select({ assignment: userRole, role: role.name })
      .from(userRole)
      .innerJoin(
        role,
        and(
          eq(role.organizationId, userRole.organizationId),
          eq(role.domain, userRole.domain),
          eq(role.id, userRole.roleId),
        ),
      )
      .where(
        and(
          inReadyOrganization(userRole.organizationId, organizationId),
          inArray(userRole.id, [...new Set(ids)]),
        ),
      );
  }

  /**
   * Get all user roles for a domain
   */
  @ReadOnly()
  async getUserRolesByDomain(organizationId: string, domain: string): Promise<UserRole[]> {
    return this.connection
      .select()
      .from(userRole)
      .where(
        and(
          inReadyOrganization(userRole.organizationId, organizationId),
          eq(userRole.domain, domain),
        ),
      );
  }

  /**
   * Get domain members with their assigned role names from the relational SSOT.
   */
  @ReadOnly()
  async getDomainMembers(organizationId: string, domain: string) {
    return this.connection
      .select({ userId: userRole.userId, role: role.name, assignment: userRole })
      .from(userRole)
      .innerJoin(
        role,
        and(
          eq(role.organizationId, userRole.organizationId),
          eq(role.domain, userRole.domain),
          eq(role.id, userRole.roleId),
        ),
      )
      .where(
        and(
          inReadyOrganization(userRole.organizationId, organizationId),
          eq(userRole.domain, domain),
        ),
      );
  }

  /** addOwner takes the pending parent lock before any bootstrap insert. */
  async initializeOrganizationAccess(
    organizationId: string,
    userId: string,
    roles: readonly RoleSeed[],
    catalog: RbacCatalog,
  ) {
    await this.membership.addOwner({ organizationId, userId });
    const scope = { kind: "org" as const, organizationId };
    const created = await this.insertRoles(scope, roles, catalog);
    const admin = created.find((item) => item.name === "admin");
    if (!admin) {
      throw new Error("Missing organization administrator role");
    }
    await this.insertUserRole({ scope, userId, roleId: admin.id, grantedBy: userId });
  }

  async createUserRole(input: AssignmentInput): Promise<UserRole> {
    await this.requireReadyParent(input.scope.organizationId);
    return this.insertUserRole(input);
  }

  private async insertUserRole(input: AssignmentInput): Promise<UserRole> {
    const assignment = one(
      await this.connection
        .insert(userRole)
        .values({
          id: sql`uuidv7()`,
          organizationId: input.scope.organizationId,
          userId: input.userId,
          roleId: input.roleId,
          domain: domainOf(input.scope),
          grantedBy: input.grantedBy,
        })
        .returning(),
    );
    InvalidationScope.touch(iamTags.org(assignment.organizationId));
    return assignment;
  }

  async updateUserRole(ref: AssignmentRef, newRoleId: string): Promise<UserRole | null> {
    if (!(await this.lockReadyParent(ref.scope.organizationId))) {
      return null;
    }
    const key = assignmentKey(ref);
    const [current] = await this.connection.select().from(userRole).where(key).for("update");
    if (!current || current.roleId === newRoleId) {
      return current ?? null;
    }
    const [target] = await this.connection
      .select({ id: role.id })
      .from(role)
      .where(roleKey({ scope: ref.scope, roleId: newRoleId }));
    if (!target) {
      return null;
    }
    const updated = one(
      await this.connection.update(userRole).set({ roleId: target.id }).where(key).returning(),
    );
    InvalidationScope.touch(iamTags.org(updated.organizationId));
    return updated;
  }

  async deleteUserRole(ref: AssignmentRef): Promise<boolean> {
    if (!(await this.lockReadyParent(ref.scope.organizationId))) {
      return false;
    }
    const key = assignmentKey(ref);
    const [current] = await this.connection
      .select({ id: userRole.id })
      .from(userRole)
      .where(key)
      .for("update");
    if (!current) {
      return false;
    }
    const removed = one(
      await this.connection
        .delete(userRole)
        .where(key)
        .returning({ organizationId: userRole.organizationId }),
    );
    InvalidationScope.touch(iamTags.org(removed.organizationId));
    return true;
  }

  /** Custom role identity and kind cannot be supplied by a caller. */
  async createRoleIfAbsent(
    input: {
      scope: AccessScope;
      name: string;
      displayName: string;
      description?: string;
    },
    catalog: RbacCatalog = snapshotRbacCatalog(),
  ): Promise<Role | null> {
    this.requireTransaction();
    const { scope, name, displayName, description } = input;
    if (!(await this.lockReadyParent(scope.organizationId))) {
      return null;
    }
    const domain = domainOf(scope);
    if (isSystemRole(catalog, domain, name)) {
      throw new Error("System role name is reserved");
    }
    const [created] = await this.connection
      .insert(role)
      .values({
        id: sql`uuidv7()`,
        organizationId: scope.organizationId,
        domain,
        name,
        displayName,
        description,
        isSystem: false,
      })
      .onConflictDoNothing({ target: [role.organizationId, role.domain, role.name] })
      .returning();
    if (created) {
      InvalidationScope.touch(iamTags.org(created.organizationId));
    }
    return created ?? null;
  }

  /** A pending project still requires a ready organization. */
  async createRoles(
    scope: AccessScope,
    inputs: readonly RoleSeed[],
    catalog: RbacCatalog = snapshotRbacCatalog(),
  ): Promise<Role[]> {
    await this.requireReadyParent(scope.organizationId);
    return this.insertRoles(scope, inputs, catalog);
  }

  private async insertRoles(
    scope: AccessScope,
    inputs: readonly RoleSeed[],
    catalog: RbacCatalog,
  ): Promise<Role[]> {
    if (!inputs.length) {
      return [];
    }
    const domain = domainOf(scope);
    const rows = inputs.map(({ name, displayName, description }) => {
      if (!isSystemRole(catalog, domain, name)) {
        throw new Error("Unknown system role");
      }
      return {
        id: sql`uuidv7()`,
        organizationId: scope.organizationId,
        domain,
        name,
        displayName,
        description,
        isSystem: true,
      };
    });
    const created = await this.connection.insert(role).values(rows).returning();
    if (created.length !== inputs.length) {
      throw new Error("Incomplete system role catalog");
    }
    InvalidationScope.touch(iamTags.org(scope.organizationId));
    return created;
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
        and(
          inReadyOrganization(role.organizationId, organizationId),
          eq(role.domain, domain),
          eq(role.name, name),
        ),
      );

    return result ?? null;
  }

  /** Read metadata and direct grants in the same statement, including unassigned roles. */
  @ReadOnly()
  async readRoleViews(
    keys: readonly RoleViewKey[],
    catalog: RbacCatalog = snapshotRbacCatalog(),
  ): Promise<RoleView[]> {
    if (!keys.length) {
      return [];
    }
    const selected = keys.map((key) =>
      key.kind === "id"
        ? { org: key.organizationId, id: key.roleId }
        : {
            org: key.scope.organizationId,
            domain: domainOf(key.scope),
            name: key.kind === "name" ? key.name : null,
          },
    );
    const rows = await this.connection
      .select({ role, resource: rolePermission.resource, action: rolePermission.action })
      .from(role)
      .innerJoin(organization, and(eq(organization.id, role.organizationId), readyOrganization))
      .leftJoin(
        project,
        and(
          eq(project.organizationId, role.organizationId),
          eq(project.provisioning, false),
          eq(project.lifecycleState, "ACTIVE"),
          eq(project.suspended, false),
          isNull(project.deletedAt),
          sql`${role.domain} = 'project:' || ${project.id}::text`,
        ),
      )
      .leftJoin(
        rolePermission,
        and(
          eq(role.isSystem, false),
          eq(rolePermission.organizationId, role.organizationId),
          eq(rolePermission.roleId, role.id),
        ),
      )
      .where(
        and(
          inArray(role.organizationId, [...new Set(selected.map((key) => key.org))]),
          or(eq(role.domain, "org"), sql`${project.id} IS NOT NULL`),
          sql`EXISTS (SELECT 1 FROM jsonb_to_recordset(${JSON.stringify(selected)}::jsonb)
          k(org uuid,id uuid,domain text,name text)
          WHERE k.org = ${role.organizationId} AND (k.id = ${role.id}
            OR (k.domain = ${role.domain} AND (k.name IS NULL OR k.name = ${role.name}))))`,
        ),
      )
      .orderBy(
        role.organizationId,
        role.domain,
        role.name,
        rolePermission.resource,
        rolePermission.action,
      );
    return groupRoleViews(rows, catalog);
  }

  /**
   * Find role by ID
   */
  @ReadOnly()
  async findRoleById(organizationId: string, roleId: string): Promise<Role | null> {
    const [result] = await this.connection
      .select()
      .from(role)
      .where(and(inReadyOrganization(role.organizationId, organizationId), eq(role.id, roleId)));

    return result ?? null;
  }

  async findRoleByIdForUpdate(ref: RoleRef): Promise<Role | null> {
    if (!(await this.lockReadyParent(ref.scope.organizationId))) {
      return null;
    }
    const [current] = await this.connection.select().from(role).where(roleKey(ref)).for("update");
    return current ?? null;
  }

  async updateRole(
    ref: RoleRef,
    updates: { displayName?: string; description?: string },
  ): Promise<Role | null> {
    const current = await this.findRoleByIdForUpdate(ref);
    if (!current || current.isSystem) {
      return null;
    }
    const { displayName, description } = updates;
    if (
      (displayName === undefined || displayName === current.displayName) &&
      (description === undefined || description === current.description)
    ) {
      return current;
    }
    const updated = one(
      await this.connection
        .update(role)
        .set({ displayName, description, updatedAt: new Date() })
        .where(and(roleKey(ref), eq(role.isSystem, false)))
        .returning(),
    );
    InvalidationScope.touch(iamTags.org(updated.organizationId));
    return updated;
  }

  /** Capture the affected users before the FK cascade. Never expose a separate bulk revoke. */
  async deleteRole(ref: RoleRef): Promise<{ name: string; affectedUserIds: string[] } | null> {
    const current = await this.findRoleByIdForUpdate(ref);
    if (!current || current.isSystem) {
      return null;
    }
    const affected = await this.connection
      .delete(userRole)
      .where(
        and(
          eq(userRole.organizationId, ref.scope.organizationId),
          eq(userRole.domain, domainOf(ref.scope)),
          eq(userRole.roleId, ref.roleId),
        ),
      )
      .returning({ userId: userRole.userId });
    const removed = one(
      await this.connection
        .delete(role)
        .where(and(roleKey(ref), eq(role.isSystem, false)))
        .returning({ organizationId: role.organizationId, name: role.name }),
    );
    InvalidationScope.touch(iamTags.org(removed.organizationId));
    return { name: removed.name, affectedUserIds: affected.map((row) => row.userId).sort() };
  }

  // ============================================================================
  // Role Permissions
  // ============================================================================

  /** Compare the stored set under the role lock, including disabled resources. */
  private async storedPermissions(roleRecord: Pick<Role, "id" | "organizationId">) {
    return this.connection
      .select({ resource: rolePermission.resource, action: rolePermission.action })
      .from(rolePermission)
      .where(
        and(
          eq(rolePermission.organizationId, roleRecord.organizationId),
          eq(rolePermission.roleId, roleRecord.id),
        ),
      );
  }

  /** Lock and validate even when clearing all permissions. */
  async setRolePermissions(
    ref: RoleRef,
    permissions: readonly { resource: string; action: string }[],
  ): Promise<{ changed: boolean } | null> {
    const current = await this.findRoleByIdForUpdate(ref);
    if (!current || current.isSystem) {
      return null;
    }
    const previous = await this.storedPermissions(current);
    const pairs = new Set(
      permissions.map(({ resource, action }) => JSON.stringify([resource, action])),
    );
    if (pairs.size !== permissions.length) {
      throw new Error("Duplicate role permission");
    }
    if (
      previous.length === pairs.size &&
      previous.every(({ resource, action }) => pairs.has(JSON.stringify([resource, action])))
    ) {
      return { changed: false };
    }

    const { id: roleId, organizationId } = current;
    const deleted = await this.connection
      .delete(rolePermission)
      .where(
        and(eq(rolePermission.organizationId, organizationId), eq(rolePermission.roleId, roleId)),
      )
      .returning({ roleId: rolePermission.roleId });
    if (deleted.length !== previous.length) {
      throw new Error("Role permission set changed concurrently");
    }
    if (permissions.length) {
      const inserted = await this.connection
        .insert(rolePermission)
        .values(
          permissions.map(({ resource, action }) => ({ organizationId, roleId, resource, action })),
        )
        .returning({ roleId: rolePermission.roleId });
      if (inserted.length !== permissions.length) {
        throw new Error("Incomplete role permission set");
      }
    }
    InvalidationScope.touch(iamTags.org(organizationId));
    return { changed: true };
  }
}
