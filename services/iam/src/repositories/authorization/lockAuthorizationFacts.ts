import { and, eq, inArray, or } from "drizzle-orm";
import type { AuthorizationSnapshot } from "../../authorization/authorizationSnapshot.js";
import type { Database } from "../../infrastructure/db/database.js";
import { organizationMember, role, rolePermission, userRole } from "../models/authorization.js";
import { user } from "../models/auth.js";

/** Called after the parent and projects have been locked in canonical order. */
export async function lockAuthorizationFacts(
  connection: Database,
  snapshot: AuthorizationSnapshot,
  mode: "share" | "update",
) {
  const { organizationId, subjects, orgAdminIds = [], roles, assignments } = snapshot;
  const users = [...new Set([...subjects.map((s) => s.userId), ...orgAdminIds])];
  // Lock the account regardless of admin status. A concurrent change in either direction must wait.
  if (users.length) {
    await connection
      .select({ id: organizationMember.id })
      .from(organizationMember)
      .where(
        and(
          eq(organizationMember.organizationId, organizationId),
          inArray(organizationMember.userId, users),
        ),
      )
      .orderBy(organizationMember.id)
      .for(mode);
    await connection
      .select({ id: user.id })
      .from(user)
      .where(inArray(user.id, users))
      .orderBy(user.id)
      .for("share");
  }
  const roleIds = roles.map((r) => r.roleId);
  if (roleIds.length || orgAdminIds.length) {
    const filter = and(
      eq(role.organizationId, organizationId),
      or(
        inArray(role.id, roleIds),
        orgAdminIds.length
          ? and(eq(role.domain, "org"), eq(role.isSystem, true), eq(role.name, "admin"))
          : undefined,
      ),
    );
    // A project writer owns its project lock. Shared organization roles remain usable in siblings.
    if (mode === "share") {
      await connection
        .select({ id: role.id })
        .from(role)
        .where(and(filter, eq(role.domain, "org")))
        .orderBy(role.id)
        .for("share");
      const projectIds = roles.filter((r) => r.scope.kind === "project").map((r) => r.roleId);
      if (projectIds.length) {
        await connection
          .select({ id: role.id })
          .from(role)
          .where(and(filter, inArray(role.id, projectIds)))
          .orderBy(role.id)
          .for("update");
      }
    } else {
      await connection
        .select({ id: role.id })
        .from(role)
        .where(filter)
        .orderBy(role.id)
        .for("update");
    }
    const custom = roles.filter((r) => !r.isSystem).map((r) => r.roleId);
    if (custom.length) {
      await connection
        .select({ id: rolePermission.roleId })
        .from(rolePermission)
        .where(
          and(
            eq(rolePermission.organizationId, organizationId),
            inArray(rolePermission.roleId, custom),
          ),
        )
        .orderBy(rolePermission.roleId, rolePermission.resource, rolePermission.action)
        .for("share");
    }
  }
  if (assignments.length || orgAdminIds.length) {
    await connection
      .select({ id: userRole.id })
      .from(userRole)
      .where(
        and(
          eq(userRole.organizationId, organizationId),
          or(
            inArray(
              userRole.id,
              assignments.map((a) => a.assignmentId),
            ),
            orgAdminIds.length
              ? and(eq(userRole.domain, "org"), inArray(userRole.userId, [...orgAdminIds]))
              : undefined,
          ),
        ),
      )
      .orderBy(userRole.id)
      .for(mode);
  }
}
