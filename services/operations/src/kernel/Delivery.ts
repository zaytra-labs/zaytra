import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { sql } from "drizzle-orm";
import type { WorkflowExecutionContext } from "@zaytra/service-runtime";
import { gauges, type Snapshot, type Observation } from "@zaytra/service-config";
import type { Kernel } from "./Kernel.js";

export type Installation = {
  installed: Snapshot;
  unavailableKeys?: string[];
  observations: Observation[];
  completeRevision?: number;
};

export function readCommand<T>(kernel: Kernel, ctx: WorkflowExecutionContext) {
  return kernel.commandResults.read<T>(ctx, "mutate");
}

export async function deliveryPage(kernel: Kernel, after?: Snapshot) {
  const cursor = after
    ? sql`and (s.scope,s.target,s.service)>(${after.scope},${after.target},${after.service})`
    : sql``;
  const rows = await kernel.db.execute<{ desired: Snapshot }>(sql`
 select desired from operations.snapshot s
 where (s.scope='instance' or exists(select from operations.assignment a where a.target=s.target and a.active and not a.cancelled))
 ${cursor} order by s.scope,s.target,s.service limit 64`);
  return rows.rows.map((row) => row.desired);
}

export async function failDelivery(kernel: Kernel, s: Snapshot, error: string) {
  await kernel.db.execute(sql`update operations.snapshot set error=${error}
 where scope=${s.scope} and service=${s.service} and target=${s.target} and desired=${JSON.stringify(s)}::jsonb`);
}

export function deliveryError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : undefined;
  return message &&
    ["INSTALLATION_MISMATCH", "INVALID_REPORT", "REPORT_CONFLICT", "POLICY_CONFLICT"].includes(
      message,
    )
    ? message
    : fallback;
}

const sample = z.strictObject({
  key: z.string(),
  target: z.string().min(1),
  value: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  observedAt: z.iso.datetime(),
  revision: z.number().int().positive(),
});
const sampleId = ({ key, target }: Observation) => JSON.stringify([key, target]);

/** Only an explicitly complete report can retire observations that disappeared. */
export function reconcileObservations(
  previous: Observation[],
  watermark: number,
  reply: Installation,
) {
  const reports = sample.array().safeParse(reply.observations);
  const {
    completeRevision: revision,
    installed: { scope, service },
  } = reply;
  if (
    !reports.success ||
    (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1))
  ) {
    throw Error("INVALID_REPORT");
  }
  const saved = new Map(previous.map((s) => [sampleId(s), s]));
  const incoming = new Map<string, Observation>();
  for (const s of reports.data) {
    if (
      !s.key.startsWith(service + ".") ||
      !gauges().some(
        (d) => d.key === s.key && (d.scope === "instance") === (scope === "instance"),
      ) ||
      (revision !== undefined && s.revision !== revision) ||
      incoming.has(sampleId(s))
    ) {
      throw Error("INVALID_REPORT");
    }
    incoming.set(sampleId(s), s);
  }
  if (revision !== undefined && revision < watermark) {
    return [];
  }
  const changed: Observation[] = [];
  for (const [id, s] of incoming) {
    const prev = saved.get(id);
    if (prev && prev.revision === s.revision && !isDeepStrictEqual(prev, s)) {
      throw Error("REPORT_CONFLICT");
    }
    if (s.revision === watermark && !prev) {
      throw Error("REPORT_CONFLICT");
    }
    if (s.revision > watermark && (!prev || prev.revision < s.revision)) {
      changed.push(s);
    }
  }
  if (
    revision === watermark &&
    previous.some((s) => s.revision === revision && !incoming.has(sampleId(s)))
  ) {
    throw Error("REPORT_CONFLICT");
  }
  return changed;
}

export async function acknowledge(kernel: Kernel, desired: Snapshot, reply: Installation) {
  const { scope, target, service } = desired;
  if (!isDeepStrictEqual(reply.installed, desired)) {
    throw Error("INSTALLATION_MISMATCH");
  }
  const db = kernel.db;
  const key = sql`target=${target} and scope=${scope} and service=${service}`;
  const [current] = (
    await db.execute<{ revision: number }>(sql`update operations.snapshot
 set installed=desired,confirmed_at=clock_timestamp(),error=null,
 unavailable_keys=${JSON.stringify(z.array(z.string()).parse(reply.unavailableKeys ?? []))}::jsonb where ${key} and desired=${JSON.stringify(desired)}::jsonb
 returning report_revision::float8 as revision`)
  ).rows;
  if (!current) {
    return;
  }
  const prev = (
    await db.execute<{ sample: Observation }>(
      sql`select sample from operations.observation where ${key}`,
    )
  ).rows;
  const changed = reconcileObservations(
    prev.map((r) => r.sample),
    current.revision,
    reply,
  );
  if (changed.length) {
    await db.execute(sql`
 insert into operations.observation(scope,target,service,key,sample_target,sample)
 select ${scope},${target},${service},item->>'key',item->>'target',item
 from jsonb_array_elements(${JSON.stringify(changed)}::jsonb) item
 on conflict(scope,target,service,key,sample_target) do update set sample=excluded.sample`);
  }
  const revision = reply.completeRevision;
  if (revision !== undefined && revision > current.revision) {
    await db.execute(
      sql`delete from operations.observation where ${key} and (sample->>'revision')::bigint<${revision}`,
    );
    await db.execute(sql`update operations.snapshot set report_revision=${revision} where ${key}`);
  }
}
