import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { QueryBuilder, type PgColumn } from "drizzle-orm/pg-core";
import { organization } from "../models/authorization.js";

export const provisionedOrganization = and(
  isNull(organization.deletedAt),
  eq(organization.provisioning, false),
);

export const readyOrganization = and(
  provisionedOrganization,
  eq(organization.lifecycleState, "ACTIVE"),
  eq(organization.suspended, false),
  sql`NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance)`,
);

/** Keep bootstrap roles and memberships private until the organization is ready. */
export function inReadyOrganization(column: PgColumn, id: string) {
  return inArray(
    column,
    new QueryBuilder()
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, id), readyOrganization)),
  );
}
