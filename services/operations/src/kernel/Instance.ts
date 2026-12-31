import { instantParam } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import type { OperatorContext } from "@zaytra/request-context";
import {
  instancePolicy,
  installedPolicy,
  noticeContent,
  type InstalledPolicy,
  type InstanceNotice,
} from "@zaytra/service-config/platform";
import {
  hashContent,
  type ServiceBroker,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { Kernel, PolicyFact } from "./Kernel.js";

const { maintenance, banner, ...settings } = instancePolicy.shape;
export const instanceChange = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("updateInstanceSettings"),
    settings: z
      .strictObject(settings)
      .refine(
        (value) =>
          (value.passwordSignIn || value.emailOtpSignIn) &&
          (!value.requireMfa || value.passwordSignIn) &&
          value.refreshTtlSeconds <= value.sessionTtlSeconds,
      ),
  }),
  z
    .strictObject({ kind: z.literal("setMaintenance"), maintenance, banner })
    .refine((value) => !value.maintenance || !!value.banner),
  z.strictObject({ kind: z.literal("scheduleInstanceNotice"), ...noticeContent.shape }),
]);
export type InstanceChange = z.infer<typeof instanceChange>;
export interface InstanceInput {
  operator: OperatorContext;
  change: InstanceChange;
}
export interface InstanceResult {
  revision?: number;
  noticeId?: string;
  fact: PolicyFact;
}

export function permission(change: InstanceChange) {
  return change.kind === "setMaintenance" ? "maintenance:manage" : "settings:write";
}

export function changeInstance(
  k: Kernel,
  operator: OperatorContext,
  change: InstanceChange,
  key: string,
) {
  const instance = k.instance;
  return k.broker.runWorkflow<InstanceResult, InstanceInput>(
    "operations.instanceCommand",
    { operator, change },
    {
      source: "client",
      clientKey: z.string().trim().min(1).max(200).parse(key),
      apiKeyId: JSON.stringify(["operator", operator.subject, change.kind, instance]),
      requestHash: hashContent(change),
    },
    {
      queueName: "aggregate_mutations",
      enqueueOptions: { queuePartitionKey: instance + ":settings:" + instance },
    },
  );
}

interface Row {
  desired: InstalledPolicy;
  installed: InstalledPolicy | null;
  confirmedAt: string | null;
  error: string | null;
}
export async function readInstance(k: Kernel, lock = false) {
  const [row] = (
    await k.db.execute<Row & Record<string, unknown>>(sql`
    SELECT desired,installed,confirmed_at AS "confirmedAt",last_error AS error
    FROM operations.instance_settings WHERE instance=${k.instance} ${lock ? sql`FOR UPDATE` : sql.empty()}`)
  ).rows;
  if (!row) {
    throw Error("Instance is not initialized");
  }
  return row;
}

export function applyInstance(
  k: Kernel,
  ctx: WorkflowExecutionContext,
  { change, operator }: InstanceInput,
) {
  return k.commandResults.once<InstanceResult>(ctx, "instance", async () => {
    const { desired } = await readInstance(k, true);
    const kind = change.kind;
    const actor = { actor: operator.subject, role: operator.role, roleEpoch: operator.roleEpoch };
    if (kind === "scheduleInstanceNotice") {
      const [row] = (
        await k.db.execute<{ id: string }>(sql`INSERT INTO operations.instance_notice
        (instance,subject,body,send_at) VALUES (${k.instance},${change.subject},${change.text},${instantParam(change.sendAt)})
        RETURNING id`)
      ).rows;
      const application = await k.commandResults.application(
        { type: "InstanceNotice", id: row!.id },
        [0],
        "notice",
      );
      return { noticeId: row!.id, fact: { application, command: kind, ...actor } };
    }
    const settings = instancePolicy.parse({
      ...desired.settings,
      ...(kind === "setMaintenance"
        ? { maintenance: change.maintenance, banner: change.banner }
        : change.settings),
    });
    const updated = { instance: k.instance, revision: desired.revision + 1, settings };
    await k.db.execute(sql`UPDATE operations.instance_settings
      SET desired=${JSON.stringify(updated)}::jsonb,last_error=NULL WHERE instance=${k.instance}`);
    const application = await k.commandResults.application(
      { type: "InstanceSettings", id: k.instance },
      [0],
      "settings",
    );
    const previous = desired.settings.requireMfa;
    return {
      revision: updated.revision,
      fact: {
        application,
        command: kind,
        ...actor,
        ...(previous !== settings.requireMfa
          ? { requireMfa: { before: previous, after: settings.requireMfa } }
          : {}),
      },
    };
  });
}

const noticeColumns = sql`id,instance,subject,body AS text,
  send_at AS "sendAt"`;
export async function listNotices(k: Kernel) {
  return (
    await k.db.execute<
      InstanceNotice & {
        acceptedAt: string | null;
        recipients: number | null;
        error: string | null;
      }
    >(sql`
    SELECT ${noticeColumns}, accepted_at AS "acceptedAt",recipients,last_error AS error
    FROM operations.instance_notice WHERE instance=${k.instance} ORDER BY created_at DESC,id DESC LIMIT 50`)
  ).rows;
}

export type InstanceDelivery = { settings: InstalledPolicy } | { notice: InstanceNotice };
export type InstanceReply = { revision: number } | { recipients: number } | { error: string };
export async function pendingInstance(k: Kernel): Promise<InstanceDelivery[]> {
  // A scheduler replica may start before the API installs the first revision.
  const [row] = (
    await k.db.execute<Pick<Row, "desired" | "installed">>(sql`
    SELECT desired, installed FROM operations.instance_settings WHERE instance=${k.instance}`)
  ).rows;
  if (!row) {
    return [];
  }
  const { desired, installed } = row;
  const notices = (
    await k.db.execute<InstanceNotice>(sql`
    SELECT ${noticeColumns} FROM operations.instance_notice WHERE instance=${k.instance}
    AND accepted_at IS NULL AND send_at<=now() AND next_attempt_at<=now()
    ORDER BY send_at,id LIMIT 16`)
  ).rows;
  return [
    ...(desired.revision === installed?.revision ? [] : [{ settings: desired }]),
    ...notices.map((notice) => ({ notice })),
  ];
}

export async function deliverInstance(
  broker: Pick<ServiceBroker, "call">,
  item: InstanceDelivery,
): Promise<InstanceReply> {
  try {
    if ("settings" in item) {
      const receipt = installedPolicy.parse(
        await broker.call("iam.installInstanceSettings", item.settings),
      );
      return isDeepStrictEqual(receipt, item.settings)
        ? { revision: receipt.revision }
        : { error: "INSTALLATION_NOT_CONFIRMED" };
    }
    const receipt = z
      .strictObject({ id: z.uuid(), recipients: z.number().int().nonnegative() })
      .parse(await broker.call("iam.deliverInstanceNotice", item.notice));
    return receipt.id === item.notice.id
      ? { recipients: receipt.recipients }
      : { error: "NOTICE_NOT_CONFIRMED" };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error.code === "SYSTEM_MAIL_UNAVAILABLE" ||
        error.code === "INCONSISTENT_REVISION" ||
        error.code === "POLICY_UNAVAILABLE")
    ) {
      return { error: error.code };
    }
    return { error: "IAM_UNAVAILABLE" };
  }
}

export async function recordInstanceDelivery(
  k: Kernel,
  item: InstanceDelivery,
  result: InstanceReply,
) {
  // A late response cannot acknowledge a newer revision or undo a success.
  if ("settings" in item) {
    const confirmed = "revision" in result && result.revision === item.settings.revision;
    await k.db.execute(sql`UPDATE operations.instance_settings SET
      installed=CASE WHEN ${confirmed} THEN desired ELSE installed END,
      confirmed_at=CASE WHEN ${confirmed} THEN clock_timestamp() ELSE confirmed_at END,
      last_error=${"error" in result ? result.error : null}
      WHERE instance=${k.instance} AND desired=${JSON.stringify(item.settings)}::jsonb
      AND installed IS DISTINCT FROM desired`);
    return;
  }
  await k.db.execute(sql`UPDATE operations.instance_notice SET
    accepted_at=CASE WHEN ${"recipients" in result} THEN clock_timestamp() END,
    recipients=${"recipients" in result ? result.recipients : null},
    next_attempt_at=clock_timestamp()+interval '60 seconds',
    last_error=${"error" in result ? result.error : null}
    WHERE instance=${k.instance} AND id=${item.notice.id} AND accepted_at IS NULL`);
}
