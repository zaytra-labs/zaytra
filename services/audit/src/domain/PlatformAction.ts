import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { BrokerCallContext } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";

const field = z.string().trim().min(1).max(512);
const input = z
  .object({
    actionId: z.uuid(),
    actorId: field,
    role: field,
    roleEpoch: z.number().int().positive(),
    action: z.enum([
      "operators.list",
      "operators.invite",
      "organizations.list",
      "operators.accessDenied",
      "operations.accessDenied",
      "workflows.payload",
    ]),
    target: field,
    reason: field,
    result: z.enum(["ALLOWED", "DENIED", "FAILED"]),
  })
  .strict();

/** Grants are server policy. Neither a producer declaration nor a payload can add a writer. */
const grants = new Map<string, ReadonlyMap<string, (target: string) => boolean>>([
  [
    "iam",
    new Map<string, (target: string) => boolean>([
      ["operators.list:ALLOWED", (target) => target === "operator-directory"],
      ["operators.invite:ALLOWED", (target) => /^user:\S+$/.test(target)],
      ["organizations.list:ALLOWED", (target) => target === "organization-directory"],
      [
        "operators.accessDenied:DENIED",
        (target) =>
          [
            "operator-directory",
            "organization-directory",
            "owner-invitations",
            "ownership-proposals",
            "tenant-lifecycle",
          ].includes(target) ||
          /^user:\S+$/.test(target) ||
          /^tenant:[0-9a-f-]{36}$/.test(target),
      ],
    ]),
  ],
  [
    "workflow-control",
    new Map<string, (target: string) => boolean>([
      ["workflows.payload:ALLOWED", (target) => /^run:[0-9]{1,15}-[0-9a-f]{64}$/.test(target)],
    ]),
  ],
  [
    "operations",
    new Map<string, (target: string) => boolean>([
      [
        "operations.accessDenied:DENIED",
        (target) =>
          [
            "profiles:read",
            "resources:read",
            "profiles:write",
            "settings:write",
            "maintenance:manage",
            "health:read",
            "workflows:disclose",
            "overrides:write",
            "snapshots:retry",
          ].includes(target),
      ],
    ]),
  ],
]);

export function platformAction(raw: unknown, context: BrokerCallContext, instanceId: string) {
  const { caller } = context;
  if (
    caller.kind !== "action" ||
    context.app ||
    context.eventHandler ||
    context.adminContext ||
    !instanceId?.trim()
  ) {
    throw new Error("PLATFORM_AUDIT_FORBIDDEN");
  }
  const action = input.parse(raw);
  if (!grants.get(caller.service)?.get(action.action + ":" + action.result)?.(action.target)) {
    throw new Error("PLATFORM_AUDIT_FORBIDDEN");
  }
  const digest = createHash("sha256")
    .update(JSON.stringify([instanceId, caller.service, action]))
    .digest("hex");
  return { ...action, instanceId, caller: caller.service, digest };
}

export async function persistPlatformAction(db: Database, a: ReturnType<typeof platformAction>) {
  return db.transaction(async (tx) => {
    const snapshot = JSON.stringify({ role: a.role, roleEpoch: a.roleEpoch });
    const inserted = await tx.execute(sql`
      INSERT INTO audit.platform_audit_entries
        (instance_id, caller, action_id, digest, actor_id, mode, source, role_snapshot, action, target, reason, result)
      VALUES (${a.instanceId}, ${a.caller}, ${a.actionId}, ${a.digest}, ${a.actorId}, 'OPERATOR',
        'OPERATOR', ${snapshot}::jsonb, ${a.action}, ${a.target}, ${a.reason}, ${a.result})
      ON CONFLICT DO NOTHING RETURNING action_id`);
    if (!inserted.rows.length) {
      const match = await tx.execute(sql`SELECT 1 FROM audit.platform_audit_entries
        WHERE instance_id = ${a.instanceId} AND caller = ${a.caller}
        AND action_id = ${a.actionId} AND digest = ${a.digest} FOR SHARE`);
      if (!match.rows.length) {
        throw new Error("PLATFORM_AUDIT_CONFLICT");
      }
    }
    return { actionId: a.actionId };
  });
}
