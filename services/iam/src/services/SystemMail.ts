import { pgInstant } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";
import type { PlatformDeliveryAdapter } from "../infrastructure/notifications/PlatformDeliveryAdapter.js";
import type {
  DeliveryAttempt,
  AttemptOutcome,
} from "../workflows/auth-delivery/dto/DeliveryAttempt.js";

export async function claimSystemMail(db: Database, max: number) {
  await db.execute(sql`WITH expired AS (
    SELECT id FROM iam.system_mail
    WHERE status = 'pending' AND (expires_at <= now() OR (attempts >= ${max} AND next_attempt_at <= now()))
    ORDER BY next_attempt_at, id LIMIT 256 FOR UPDATE SKIP LOCKED
  ) UPDATE iam.system_mail m SET status = 'failed' FROM expired WHERE m.id = expired.id`);
  const result = await db.execute<DeliveryAttempt & Record<string, unknown>>(sql`
    WITH due AS (
      SELECT id FROM iam.system_mail WHERE status = 'pending' AND next_attempt_at <= now()
      AND expires_at > now() AND attempts < ${max} ORDER BY next_attempt_at,id LIMIT 32 FOR UPDATE SKIP LOCKED
    ) UPDATE iam.system_mail m SET attempts = attempts + 1, next_attempt_at = now() + interval '60 seconds'
    FROM due WHERE m.id = due.id RETURNING m.id, m.attempts AS attempt, true AS system`);
  return result.rows;
}

export async function sendSystemMail(
  db: Database,
  transport: Pick<PlatformDeliveryAdapter, "send"> | undefined,
  input: DeliveryAttempt,
): Promise<AttemptOutcome> {
  const { rows } = await db.execute<{
    purpose: "invitation" | "security" | "test" | "notice";
    subject: string | null;
    body: string | null;
    recipient: string;
    locale: string | null;
    expires: string;
    invitation: string | null;
  }>(sql`
    SELECT m.purpose, n.subject, n.body, u.email AS recipient, u.locale, m.expires_at AS expires, i.id AS invitation
    FROM iam.system_mail m JOIN iam.platform_identity u ON m.user_id = u.id
    LEFT JOIN iam.instance_notice n ON n.id = m.notice_id
    LEFT JOIN iam.operator_invitation i ON i.id = m.invitation_id AND i.user_id = u.id
      AND i.email = u.email AND i.expires_at > now() AND u.status = 'active'
      AND EXISTS (
        SELECT FROM iam.operator_assignment owner JOIN iam.auth_user issuer ON issuer.id = owner.user_id
        WHERE owner.user_id = i.invited_by AND owner.role = 'Owner'
          AND (owner.expires_at IS NULL OR owner.expires_at > now()) AND issuer.status = 'active'
          AND issuer.email_verified AND NOT issuer.synthetic_email AND owner.role_epoch = i.issuer_epoch
      )
    WHERE m.id = ${input.id} AND m.status = 'pending' AND m.attempts = ${input.attempt}
      AND u.email_verified AND NOT u.synthetic_email AND m.expires_at > now()
      AND (m.purpose <> 'notice' OR (n.id IS NOT NULL AND u.status = 'active'))
      AND (m.purpose <> 'invitation' OR i.id IS NOT NULL)`);
  const row = rows[0];
  if (!row) {
    return "cancelled";
  }
  if (!transport) {
    return "retry";
  }
  await transport.send({
    reference: input.id,
    recipient: row.recipient,
    locale: row.locale ?? "en",
    // Drizzle returns raw timestamptz columns as strings for execute().
    expiresAt: pgInstant(row.expires),
    purpose: row.purpose,
    secret: row.invitation ?? "",
    ...(row.purpose === "notice" ? { notice: { subject: row.subject!, text: row.body! } } : {}),
  });
  return "sent";
}

export async function recordSystemMail(
  tx: Database,
  input: DeliveryAttempt,
  outcome: AttemptOutcome,
  delay: number | undefined,
) {
  const status = outcome === "sent" || outcome === "cancelled" ? outcome : "failed";
  const retry = outcome === "retry" && !!delay;
  const next = sql`now() + make_interval(secs => ${delay ?? 0})`;
  await tx.execute(sql`UPDATE iam.system_mail
    SET status = CASE WHEN ${retry} AND ${next} < expires_at THEN 'pending' ELSE ${status} END,
        next_attempt_at = LEAST(expires_at, ${next})
    WHERE id = ${input.id} AND status = 'pending' AND attempts = ${input.attempt}`);
}
