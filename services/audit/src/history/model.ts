import { addMilliseconds, fromEpochMilliseconds, instant } from "@zaytra/drizzle-query";
import { createHash } from "node:crypto";
import { canonicalJson } from "@zaytra/event-contracts";
import { z } from "zod";

export const hour = 3_600_000;
export const maxRows = 100_000;
export const timestamp = z.iso.datetime({ precision: 6 });
export const instanceKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
const code = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.:-]{0,127}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const identity = z.strictObject({
  kind: z.enum(["iam", "disclosure", "events"]),
  source: code,
  eventId: z.union([z.uuid(), z.string().regex(/^(?:[0-9a-f]{32}|resolution:[0-9a-f-]{36})$/)]),
});
export const expectation = identity.extend({
  occurredAt: timestamp,
  digest: hash.optional(),
  application: z
    .strictObject({
      sequence: z.string().regex(/^[1-9][0-9]{0,18}$/),
      positions: z.array(z.number().int().nonnegative()).min(1),
    })
    .optional(),
});
export const publication = expectation.extend({
  digest: hash,
  sequence: z.number().int().positive(),
  publishedAt: timestamp,
});
export const entry = expectation.extend({
  digest: hash,
  recordedAt: timestamp,
  retainUntil: timestamp.nullable(),
  details: z.strictObject({
    action: code,
    schemaVersion: z.number().int().positive(),
    targetType: code.optional(),
    tenantSummary: z
      .strictObject({
        scope: z.enum(["ORGANIZATION", "PROJECT"]),
        actorType: z.literal("SYSTEM"),
        organizationId: z.uuid(),
        projectId: z.uuid().optional(),
      })
      .optional(),
    accessChanges: z
      .array(
        z.strictObject({
          position: z.number().int().nonnegative(),
          type: z.enum([
            "ownership",
            "memberInvite",
            "memberRemove",
            "memberAccessGrant",
            "memberRoleChange",
            "memberAccessRemove",
            "roleCreate",
            "roleUpdate",
            "roleDelete",
          ]),
          targetRef: hash.optional(),
        }),
      )
      .optional(),
    result: z.enum(["ALLOWED", "DENIED", "FAILED", "PENDING", "UNKNOWN"]),
    scope: z.enum(["INSTANCE", "ORGANIZATION", "PROJECT", "APPLICATION"]),
    organizationId: z.uuid().optional(),
    projectId: z.uuid().optional(),
    applicationId: z.uuid().optional(),
    realmId: z.uuid().optional(),
    mode: code.optional(),
    actorType: code,
    actorRef: hash.optional(),
    targetRef: hash,
    role: code.optional(),
    requireMfa: z.boolean().optional(),
    roleEpoch: z.number().int().positive().optional(),
    phase: code.optional(),
    outcome: code.optional(),
    reasonCategory: code.optional(),
    channel: code.optional(),
    method: code.optional(),
    changedFields: z.array(code).optional(),
    affected: z.number().int().nonnegative().optional(),
    attemptId: z.uuid().optional(),
    commandAttemptId: z.uuid().optional(),
    requestRef: hash.optional(),
    parentEventId: z.uuid().optional(),
    commandRef: hash.optional(),
    groupRef: hash.optional(),
    sequence: z.number().int().positive().optional(),
    applicationSequence: z
      .string()
      .regex(/^[1-9][0-9]{0,18}$/)
      .optional(),
    positions: z.array(z.number().int().nonnegative()).optional(),
  }),
});

export const period = z.strictObject({ instance: instanceKey, from: timestamp, to: timestamp });
export type Period = z.infer<typeof period>;
export type Identity = z.infer<typeof identity>;
export type Expectation = z.infer<typeof expectation>;
export type Publication = z.infer<typeof publication>;
export type Entry = z.infer<typeof entry>;

export function closedHour(instance: string, from: string, now = Date.now()): Period {
  const start = instant(from);
  const end = addMilliseconds(start, hour);
  if (!start.endsWith(":00:00.000000Z") || end > fromEpochMilliseconds(now)) {
    throw Error("OPEN_OR_UNALIGNED_HOUR");
  }
  return period.parse({ instance, from: start, to: end });
}

export function inPeriod(row: { occurredAt: string }, window: Period) {
  return row.occurredAt >= window.from && row.occurredAt < window.to;
}

export function key(row: Identity) {
  // Events owns one global ID namespace. Disclosures are scoped to their caller.
  return [row.kind, row.kind === "disclosure" ? row.source : "", row.eventId].join("/");
}

export function fingerprint(value: unknown) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function samePeriod(a: Period, b: Period) {
  return a.instance === b.instance && a.from === b.from && a.to === b.to;
}

export const evidenceBatch = z.strictObject({
  schemaVersion: z.literal(1),
  window: period,
  entries: z.array(entry).min(1).max(500),
});
export const version = z.strictObject({
  hash,
  versionId: z.string().min(1).max(1024),
  archivedAt: timestamp,
  retainUntil: timestamp,
});
export type Version = z.infer<typeof version>;
export type Stored = { row: Entry; receipt: Version };

export const issue = z.strictObject({
  stage: z.enum(["owner", "source", "audit", "archive"]),
  code: z.enum([
    "missing",
    "unexpected",
    "duplicate",
    "mismatch",
    "late",
    "unknown",
    "unavailable",
  ]),
  id: z.string().max(300).optional(),
});
export type Issue = z.infer<typeof issue>;
export type Snapshot = {
  actions: Expectation[];
  publications: Publication[];
  accepted: Entry[];
  unknown: string[];
  unavailable: Issue[];
};
