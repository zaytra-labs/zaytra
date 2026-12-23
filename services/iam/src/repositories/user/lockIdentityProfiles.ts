import { and, eq, inArray, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import { authUser, type applicationProfile, type platformUser } from "../models/auth.js";

/** Lock identities first and profiles second, each in ID order, in the caller's transaction.
 * A locking clause on the joined identity view would also lock the shared Realm row.
 */
export async function lockIdentityProfiles(
  tx: Database,
  realmId: string | SQL<string>,
  profile: typeof platformUser | typeof applicationProfile,
  candidates: SQLWrapper | readonly string[],
): Promise<string[]> {
  const identities = await tx
    .select({ id: authUser.id })
    .from(authUser)
    .where(and(eq(authUser.realmId, realmId), inArray(authUser.id, candidates)))
    .orderBy(authUser.id)
    .for("update");
  if (!identities.length) {
    return [];
  }
  const profiles = await tx
    .select({ id: profile.id })
    .from(profile)
    .where(
      and(
        eq(profile.realmId, realmId),
        inArray(
          profile.id,
          identities.map(({ id }) => id),
        ),
      ),
    )
    .orderBy(profile.id)
    .for("update");
  return profiles.map(({ id }) => id);
}
