import { eq, and, isNull } from "drizzle-orm";
import { organization } from "../models/authorization.js";
import { BaseRepository } from "../BaseRepository.js";
import { readyOrganization } from "./organizationReadiness.js";
export const pendingOrganization = and(
  isNull(organization.deletedAt),
  eq(organization.provisioning, true),
);
export function one<T>(rows: T[]): T {
  if (rows.length !== 1) {
    throw new Error("Expected exactly one IAM row to change");
  }
  return rows[0]!;
}

/** Membership and role writes serialize with parent closure on the active transaction. */
export abstract class OrganizationChildRepository extends BaseRepository {
  /** Even a direct repository call must serialize with organization closure.
   * Keep the shared mode of independent project writes. Bootstrap uses its own methods. */
  protected async lockReadyParent(id: string) {
    this.requireTransaction();
    const [parent] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, id), readyOrganization))
      .for("share");
    return !!parent;
  }
  protected async requireReadyParent(id: string) {
    if (!(await this.lockReadyParent(id))) {
      throw new Error("Organization is not ready");
    }
  }
}
