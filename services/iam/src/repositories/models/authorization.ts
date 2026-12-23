import {
  text,
  boolean,
  check,
  foreignKey,
  primaryKey,
  timestamp,
  index,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { platformUser } from "./auth.js";
import { iamSchema } from "./schema.js";

// ============================================================================
// Organization table
// Organization is the top-level entity for multi-tenancy
// Users belong to organizations, and organizations contain projects
// ============================================================================

export const organization = iamSchema.table(
  "organization",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Ordinary reads and writes require local confirmation of the Media group. */
    lifecycleState: text("lifecycle_state").notNull().default("ACTIVE"),
    provisionId: text("provision_id"),
    initialProfile: text("initial_profile"),
    suspended: boolean("suspended")
      .notNull()
      .generatedAlwaysAs(
        sql`holds @> '{"OPERATOR":{"active":true}}' OR holds @> '{"BILLING":{"active":true}}'`,
      ),
    provisioning: boolean("provisioning").notNull().default(false),
    /** URL-friendly identifier (e.g., "my-org") */
    name: varchar("name", { length: 128 }).notNull(),
    /** Human-readable display name (e.g., "My Organization") */
    displayName: varchar("display_name", { length: 256 }).notNull(),
    /** Media file ID for organization logo (references media service) */
    logoId: text("logo_id"),
    logoAttachmentId: text("logo_attachment_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "organization_provisioning_state",
      sql`${table.provisioning} = (${table.lifecycleState} IN ('PROVISIONING','CANCELLING','CANCELLED')) AND (${table.lifecycleState} <> 'CANCELLED' OR ${table.deletedAt} IS NOT NULL)`,
    ),
    uniqueIndex("idx_organization_name")
      .on(table.name)
      .where(sql`lifecycle_state <> 'CANCELLED'`),
  ],
);

export type Organization = typeof organization.$inferSelect;
export type NewOrganization = typeof organization.$inferInsert;

// ============================================================================
// Application table
// Applications are organization-owned IAM resources
// ============================================================================

export const application = iamSchema.table(
  "application",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** URL-friendly identifier, unique within an organization */
    name: varchar("name", { length: 128 }).notNull(),
    /** Human-readable application name */
    displayName: varchar("display_name", { length: 256 }).notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", {
      withTimezone: true,
      mode: "string",
    }),
  },
  (table) => [
    index("idx_application_org").on(table.organizationId),
    unique("application_organization_id_id_unique").on(table.organizationId, table.id),
    uniqueIndex("idx_application_org_name").on(table.organizationId, table.name),
  ],
);

export type Application = typeof application.$inferSelect;
export type NewApplication = typeof application.$inferInsert;

// ============================================================================
// Organization Member table
// Links users to organizations
// ============================================================================

export const organizationMember = iamSchema.table(
  "organization_member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => platformUser.id, { onDelete: "restrict" }),
    /** Organization owner flag. Only one member per org can have is_owner=true */
    isOwner: boolean("is_owner").notNull().default(false),
    invitedBy: varchar("invited_by", { length: 128 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_org_member_org").on(table.organizationId),
    index("idx_org_member_user").on(table.userId),
    uniqueIndex("idx_org_member_one_owner")
      .on(table.organizationId)
      .where(sql`${table.isOwner}`),
    uniqueIndex("idx_org_member_unique").on(table.organizationId, table.userId),
  ],
);

export type OrganizationMember = typeof organizationMember.$inferSelect;
export type NewOrganizationMember = typeof organizationMember.$inferInsert;

// ============================================================================
// Role table
// Roles are scoped to organizations and domains
// ============================================================================

export const role = iamSchema.table(
  "role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Domain scope: "org" for organization-level, or "project:{id}" for project-level
    domain: varchar("domain", { length: 128 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    displayName: varchar("display_name", { length: 256 }),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_role_org").on(table.organizationId),
    index("idx_role_domain").on(table.organizationId, table.domain),
    unique("role_organization_id_id_unique").on(table.organizationId, table.id),
    unique("role_organization_id_domain_id_unique").on(
      table.organizationId,
      table.domain,
      table.id,
    ),
    // Same role name can exist in different domains
    uniqueIndex("idx_role_org_domain_name").on(table.organizationId, table.domain, table.name),
  ],
);

export type Role = typeof role.$inferSelect;
export type NewRole = typeof role.$inferInsert;

// ============================================================================
// Role Permission table
// Stores permissions for custom roles (system role grants come from @zaytra/rbac)
// ============================================================================

export const rolePermission = iamSchema.table(
  "role_permission",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").notNull(),
    resource: varchar("resource", { length: 128 }).notNull(),
    action: varchar("action", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "role_permission_pkey",
      columns: [table.roleId, table.resource, table.action],
    }),
    index("idx_role_permission_org").on(table.organizationId),
    check("role_permission_action_check", sql`${table.action} IN ('read', 'write', 'admin')`),
    foreignKey({
      name: "role_permission_organization_role_fk",
      columns: [table.organizationId, table.roleId],
      foreignColumns: [role.organizationId, role.id],
    }).onDelete("cascade"),
  ],
);

export type RolePermission = typeof rolePermission.$inferSelect;
export type NewRolePermission = typeof rolePermission.$inferInsert;

// ============================================================================
// User-Role table (single source of truth for user-role assignments)
// ============================================================================

export const userRole = iamSchema.table(
  "user_role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    roleId: uuid("role_id").notNull(),
    // Domain scope: "org" for organization-level, or "project:{id}" for project-level
    domain: varchar("domain", { length: 256 }).notNull(),
    grantedBy: varchar("granted_by", { length: 128 }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_user_role_org_user").on(table.organizationId, table.userId),
    index("idx_user_role_org_role").on(table.organizationId, table.roleId),
    index("idx_user_role_user").on(table.userId),
    index("idx_user_role_domain").on(table.domain),
    foreignKey({
      name: "user_role_organization_domain_role_fk",
      columns: [table.organizationId, table.domain, table.roleId],
      foreignColumns: [role.organizationId, role.domain, role.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "user_role_organization_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [organizationMember.organizationId, organizationMember.userId],
    }).onDelete("cascade"),
    // Unique constraint: one role per user per domain per organization
    uniqueIndex("idx_user_role_unique").on(table.organizationId, table.userId, table.domain),
  ],
);

export type UserRole = typeof userRole.$inferSelect;
export type NewUserRole = typeof userRole.$inferInsert;
