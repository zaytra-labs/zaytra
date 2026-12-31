import { instantParam } from "@zaytra/drizzle-query";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { auditFailureCode } from "../infrastructure/auditFailureCode.js";
import { consoleLogger, KernelError } from "@zaytra/service-runtime";
import type { IamSecurityEvent } from "../domain/IamSecurity.js";
import type { Database } from "../infrastructure/db/database.js";

function decision(event: IamSecurityEvent) {
  switch (event.outcome) {
    case "pending":
    case "started":
      return "PENDING";
    case "success":
      return event.reasonCategory === "verification_required" ? "PENDING" : "ALLOWED";
    case "failure":
      return [
        "rolled_back",
        "skipped",
        "internal_error",
        "audit_unavailable",
        "unavailable",
        "delivery_unavailable",
        "provider_error",
        "unknown",
      ].includes(event.reasonCategory)
        ? "FAILED"
        : "DENIED";
  }
}

async function append(tx: Database, instanceId: string, event: IamSecurityEvent) {
  if (event.phase === "result" || event.phase === "effect") {
    const start = await tx.execute(sql`
      SELECT 1 FROM audit.platform_audit_entries
      WHERE instance_id = ${instanceId} AND caller = 'iam'
        AND action_id = ${"iam:" + event.attemptId} AND security->>'phase' = 'started'
        AND security->>'mode' = ${event.mode} AND security->>'realmId' = ${event.realmId}
        AND security->>'keyVersion' = ${String(event.keyVersion)}
        AND security->'safeDiff'->>'channel' = ${event.safeDiff.channel}
        AND organization_id IS NOT DISTINCT FROM ${event.organizationId ?? null}::text
        AND security->>'applicationId' IS NOT DISTINCT FROM ${event.applicationId ?? null}::text
      FOR SHARE`);
    if (!start.rows.length) {
      throw new KernelError("IAM_AUDIT_ATTEMPT_MISMATCH", "IAM_AUDIT_ATTEMPT_MISMATCH");
    }
  }
  if ("commandAttemptId" in event && event.outcome !== "started") {
    const start = await tx.execute(sql`
      SELECT 1 FROM audit.platform_audit_entries
      WHERE instance_id = ${instanceId} AND caller = 'iam'
        AND action_id = ${"iam:" + event.commandAttemptId}
        AND security->>'phase' = 'administration' AND security->>'outcome' = 'started'
        AND action = ${event.action} AND target = ${event.targetType} AND actor_id = ${event.actorId}
        AND organization_id = ${event.organizationId}
        AND security->>'applicationId' = ${event.applicationId}
        AND security->>'requestId' = ${event.requestId}
        AND (security->>'targetId' IS NULL OR security->>'targetId' = ${event.targetId ?? null}::text)
      FOR SHARE`);
    if (!start.rows.length) {
      throw new KernelError("IAM_AUDIT_ATTEMPT_MISMATCH", "IAM_AUDIT_ATTEMPT_MISMATCH");
    }
  }
  const actionId = "iam:" + event.eventId;
  // Parsed fields are ordered by the closed schema, including the nested diff.
  const digest = createHash("sha256")
    .update(JSON.stringify([instanceId, "iam", event]))
    .digest("hex");
  const actor = event.phase === "rejected" ? null : event.actorId;
  const organizationId = event.phase === "rejected" ? null : event.organizationId;
  const target = event.phase === "administration" ? event.targetType : event.category;
  const inserted = await tx.execute(sql`
    INSERT INTO audit.platform_audit_entries
      (instance_id, caller, action_id, digest, actor_id, mode, source, role_snapshot,
       action, target, reason, result, organization_id, security, recorded_at, applied_at)
    VALUES (${instanceId}, 'iam', ${actionId}, ${digest}, ${actor ?? "anonymous"},
      'SYSTEM', 'SYSTEM', '{}'::jsonb, ${event.action}, ${target}, ${event.reasonCategory},
      ${decision(event)}, ${organizationId ?? null}, ${JSON.stringify(event)}::jsonb, clock_timestamp(),
      ${instantParam(event.phase === "administration" ? event.occurredAt : null)})
    ON CONFLICT DO NOTHING RETURNING action_id`);
  if (!inserted.rows.length) {
    const existing = await tx.execute(sql`SELECT 1 FROM audit.platform_audit_entries
      WHERE instance_id = ${instanceId} AND caller = 'iam' AND action_id = ${actionId}
        AND digest = ${digest} FOR SHARE`);
    if (!existing.rows.length) {
      throw new KernelError("IAM_AUDIT_CONFLICT", "IAM_AUDIT_CONFLICT");
    }
  }
  return { instanceId, eventId: event.eventId };
}

function remainingTime(deadline: number) {
  const remaining = deadline - Date.now();
  if (!Number.isSafeInteger(remaining) || remaining <= 0) {
    throw new KernelError("IAM_AUDIT_DEADLINE", "IAM_AUDIT_DEADLINE");
  }
  return Math.min(1500, remaining);
}

async function boundTransaction(tx: Database, deadline: number) {
  const timeout = remainingTime(deadline);
  await tx.execute(sql`SELECT set_config('statement_timeout', ${String(timeout)}, true),
    set_config('transaction_timeout', '4s', true)`);
}

export async function recordIamSecurity(
  db: Database,
  instanceId: string,
  event: IamSecurityEvent,
  deadline = Date.now() + 2500,
) {
  remainingTime(deadline);
  return db.transaction(async (tx) => {
    // Recheck after checkout and before commit. An expired waiter cannot
    // create a fresh write when a connection finally becomes available.
    await boundTransaction(tx, deadline);
    const receipt = await append(tx, instanceId, event);
    remainingTime(deadline);
    return receipt;
  });
}

/** The real insert path must be writable and protected. Never retain a synthetic attempt. */
export async function assertIamSecurityReady(
  db: Database,
  instanceId: string,
  deadline = Date.now() + 2500,
) {
  remainingTime(deadline);
  // A busy writer pool can reject a checkout before the probe begins. Retry
  // only that case, once and within the original caller's deadline.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await probe(db, instanceId, deadline);
    } catch (error) {
      const code = auditFailureCode(error);
      const retry = attempt === 1 && code === "AUDIT_CONNECTION_TIMEOUT" && Date.now() < deadline;
      consoleLogger.error({ code, attempt, retry }, "Audit readiness probe failed");
      if (!retry) {
        break;
      }
    }
  }
  throw new KernelError("IAM_AUDIT_NOT_READY", "IAM_AUDIT_NOT_READY");
}

async function probe(db: Database, instanceId: string, deadline: number) {
  const rollback = new Error("Discard Audit probe");
  const id = randomUUID();
  const start = {
    eventId: id,
    attemptId: id,
    schemaVersion: 1,
    category: "platform_auth_security",
    action: "transaction_start",
    mode: "platform",
    realmKind: "platform",
    realmId: randomUUID(),
    keyVersion: 1,
    safeDiff: { channel: "headless" },
    actorType: "anonymous",
    providerEntered: false,
  } as const;
  try {
    await db.transaction(async (tx) => {
      await boundTransaction(tx, deadline);
      await append(tx, instanceId, {
        ...start,
        phase: "started",
        outcome: "started",
        reasonCategory: "started",
      });
      await append(tx, instanceId, {
        ...start,
        eventId: randomUUID(),
        phase: "result",
        outcome: "failure",
        reasonCategory: "unavailable",
      });
      const guards = await tx.execute(sql`SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'audit.platform_audit_entries'::regclass
          AND tgname IN ('platform_audit_immutable','platform_audit_retention') AND tgenabled IN ('O','A')
          AND to_regclass('audit.platform_iam_result') IS NOT NULL
          AND to_regclass('audit.platform_iam_command_result') IS NOT NULL
          AND to_regclass('audit.iam_security_attempts') IS NOT NULL
          AND to_regclass('audit.iam_security_changes') IS NOT NULL`);
      if (guards.rows.length !== 2) {
        throw new Error("Missing Audit protections");
      }
      remainingTime(deadline);
      throw rollback;
    });
  } catch (error) {
    if (error === rollback) {
      return { instanceId, ready: true };
    }
    throw error;
  }
  throw new Error("Audit probe did not roll back");
}
