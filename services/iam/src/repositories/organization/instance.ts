import { InvalidationScope, iamTags } from "@zaytra/cache";
import { KernelError } from "@zaytra/service-runtime";
import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { prepareRealmClosure } from "../auth-session/lockSessions.js";
import {
  initialInstancePolicy,
  type InstalledPolicy,
  type InstanceNotice,
  type InstancePolicy,
} from "@zaytra/service-config/platform";
import type { Database } from "../../infrastructure/db/database.js";
import { policy } from "./capacity.js";

export async function currentSettings(db: Database, instance: string) {
  const [row] = (
    await db.execute<{ revision: number; settings: InstancePolicy }>(sql`
    SELECT revision, settings FROM iam.instance_settings WHERE instance=${instance}`)
  ).rows;
  return {
    instance,
    revision: row?.revision ?? 0,
    settings: row?.settings ?? initialInstancePolicy,
  };
}

export async function installSettings(db: Database, next: InstalledPolicy, mail: boolean) {
  const { instance, revision, settings } = next;
  // Same row as ownerCapacity and an instance limit installation. Never
  // report an uncommitted registration change as effective.
  if (!(await policy(db, "instance", instance))) {
    throw new KernelError("POLICY_UNAVAILABLE", "POLICY_UNAVAILABLE");
  }
  const current = await currentSettings(db, instance);
  if (revision < current.revision) {
    return current;
  }
  if (revision === current.revision) {
    if (!isDeepStrictEqual(current.settings, settings)) {
      throw new KernelError("INCONSISTENT_REVISION", "INCONSISTENT_REVISION");
    }
    return current;
  }
  if (!settings.passwordSignIn && !mail) {
    throw new KernelError("SYSTEM_MAIL_UNAVAILABLE", "SYSTEM_MAIL_UNAVAILABLE");
  }
  await db.execute(sql`INSERT INTO iam.instance_settings AS s
      (instance, revision, maintenance, settings)
    VALUES (${instance},${revision},${settings.maintenance},${JSON.stringify(settings)}::jsonb)
    ON CONFLICT(instance) DO UPDATE SET revision=excluded.revision,
      resumed_at=CASE WHEN s.maintenance AND NOT excluded.maintenance THEN clock_timestamp()
        ELSE s.resumed_at END,
      maintenance=excluded.maintenance,settings=excluded.settings`);
  // Fence in-flight provider construction. The deployment bootstrap policy,
  // client credentials and callbacks remain independent. MFA covers both clients.
  const before = current.settings;
  const mfaChanged = before.requireMfa !== settings.requireMfa;
  if (before.maintenance !== settings.maintenance || mfaChanged) {
    InvalidationScope.touch(iamTags.instance("settings"));
  }
  if (
    mfaChanged ||
    before.passwordSignIn !== settings.passwordSignIn ||
    before.emailOtpSignIn !== settings.emailOtpSignIn ||
    before.socialSignIn !== settings.socialSignIn ||
    before.sessionTtlSeconds !== settings.sessionTtlSeconds ||
    before.refreshTtlSeconds !== settings.refreshTtlSeconds
  ) {
    const { rows } = await db.execute<{ id: string }>(
      sql`UPDATE iam.auth_realm SET revision=revision+1 WHERE kind='platform' RETURNING id`,
    );
    for (const { id } of rows) {
      InvalidationScope.touch(iamTags.realm(id));
      if (mfaChanged && settings.requireMfa) {
        // Serialize with exchanges and account writes. The session deletion
        // trigger closes the corresponding access and refresh families.
        await prepareRealmClosure(db, id);
        await db.execute(
          sql`DELETE FROM iam.auth_session WHERE realm_id=${id} AND factor_state <> 'verified'`,
        );
      }
    }
  }
  return next;
}

export function registrationFailure(
  settings: Pick<InstancePolicy, "maintenance" | "registration">,
  invited: boolean,
) {
  if (settings.maintenance) {
    return "TENANT_SUSPENDED";
  }
  if (settings.registration === "CLOSED") {
    return "REGISTRATION_CLOSED";
  }
  if (settings.registration === "INVITE_ONLY" && !invited) {
    return "INVITATION_REQUIRED";
  }
}

// Select the audience once, at the announced time. A retry after lost
// acknowledgement never rediscovers recipients or duplicates their mail.
export async function acceptNotice(db: Database, notice: InstanceNotice) {
  const { id, subject, text, sendAt } = notice;
  const created = await db.execute(sql`INSERT INTO iam.instance_notice(id, subject, body, send_at)
    SELECT ${id},${subject},${text},${sendAt}::timestamptz WHERE ${sendAt}::timestamptz<=clock_timestamp()
    ON CONFLICT DO NOTHING RETURNING id`);
  if (created.rows.length) {
    await db.execute(sql`WITH deliveries AS (
      INSERT INTO iam.system_mail(purpose,user_id,notice_id)
      SELECT 'notice',id,${id} FROM iam.platform_identity
        WHERE status='active' AND email_verified AND NOT synthetic_email
      RETURNING id
    ) UPDATE iam.instance_notice SET recipients=(SELECT count(*) FROM deliveries) WHERE id=${id}`);
  }
  const [receipt] = (
    await db.execute<{ id: string; recipients: number }>(sql`
    SELECT id, recipients FROM iam.instance_notice
      WHERE id=${id} AND subject=${subject} AND body=${text} AND send_at=${sendAt}::timestamptz`)
  ).rows;
  if (!receipt) {
    throw Error("INVALID_NOTICE");
  }
  return receipt;
}
