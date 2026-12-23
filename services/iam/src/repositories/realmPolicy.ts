import { InvalidationScope, iamTags } from "@zaytra/cache";
import { prepareRealmClosure } from "./auth-session/lockSessions.js";
import { APPLICATION_OAUTH_SCOPES } from "../auth/applicationOAuthPolicy.js";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";
import {
  applicationOauthResource,
  authConfiguration,
  authRealm,
  applicationAuthConfiguration,
  type NewApplicationAuthConfigurationRecord,
} from "./models/index.js";

type Policy = Omit<NewApplicationAuthConfigurationRecord, "realmId">;

/** Called inside the same IAM transaction that inserted the application. */
export async function provisionApplicationRealm(
  db: Database,
  applicationId: string,
  enabled: boolean,
  policy: Policy,
) {
  const [realm] = await db
    .insert(authRealm)
    .values({ kind: "application", applicationId, enabled })
    .returning({ id: authRealm.id });
  if (!realm) {
    throw new Error("Cannot create application Realm");
  }
  await db.insert(authConfiguration).values({ ...policy, realmId: realm.id });
  await db.insert(applicationOauthResource).values({
    id: sql`uuidv7()::text`,
    realmId: realm.id,
    identifier: policy.resource,
    name: "Application",
    allowedScopes: [...APPLICATION_OAUTH_SCOPES],
  });
  return readPolicy(db, applicationId);
}

export async function updateApplicationPolicy(
  db: Database,
  applicationId: string,
  patch: Partial<Omit<Policy, "resource">> & { realmEnabled?: boolean },
) {
  const { realmEnabled, ...fields } = patch;
  if (realmEnabled === false) {
    const [current] = await db
      .select({ id: authRealm.id, enabled: authRealm.enabled })
      .from(authRealm)
      .where(eq(authRealm.applicationId, applicationId))
      .for("update");
    if (current?.enabled) {
      await prepareRealmClosure(db, current.id);
    }
  }
  const [realm] = await db
    .update(authRealm)
    .set({ enabled: realmEnabled, revision: sql`${authRealm.revision} + 1` })
    .where(eq(authRealm.applicationId, applicationId))
    .returning({ id: authRealm.id });
  if (!realm) {
    return [];
  }
  InvalidationScope.touch(iamTags.realm(realm.id));
  await db
    .update(authConfiguration)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(authConfiguration.realmId, realm.id));
  return readPolicy(db, applicationId);
}

async function readPolicy(db: Database, applicationId: string) {
  return db
    .select()
    .from(applicationAuthConfiguration)
    .where(eq(applicationAuthConfiguration.applicationId, applicationId));
}
