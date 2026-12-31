import {
  instant,
  fromEpochMilliseconds,
  epochMicroseconds,
  addMilliseconds,
} from "@zaytra/drizzle-query";
import { businessPoolOptions } from "@zaytra/service-runtime";
import { Client } from "pg";
import { z } from "zod";
import {
  assess,
  confirmed,
  hasConfirmedReport,
  history,
  telemetry,
  type Report,
} from "./history.js";
import { closedHour, hour, identity, instanceKey, type Period, type Snapshot } from "./model.js";
import { delayed, snapshot } from "./reader.js";
import { blocking } from "./reconcile.js";
import { LockedBucket, type Archive } from "./s3.js";

const setting = z.string().trim().min(1);
const config = z
  .object({
    HISTORY_INSTANCE: instanceKey,
    HISTORY_BUCKET: setting,
    HISTORY_REPORT_BUCKET: setting,
    HISTORY_BUCKET_OWNER: z.string().regex(/^[0-9]{12}$/),
    HISTORY_RETENTION_DAYS: z.coerce.number().int().positive(),
    HISTORY_EXTERNAL_DIRECTORY: setting.optional(),
  })
  .refine((value) => value.HISTORY_BUCKET !== value.HISTORY_REPORT_BUCKET);

const output = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n");

async function inspect(window: Period, archive: Archive, reports: Archive, id: string) {
  const matches = (item: { eventId: string }) => item.eventId === id;
  let found = false;
  try {
    const records = (await confirmed(archive, window)).filter(({ row }) => matches(row));
    found = records.length > 0;
    for (const record of records) {
      output({ window, ...record });
    }
  } catch {
    // The independent report store may still explain a failed delivery.
    output({ ...window, level: "critical", code: "ARCHIVE_UNAVAILABLE" });
    process.exitCode = 1;
  }
  for await (const { assessment, receipt } of history(reports, window)) {
    const relevant = (value?: string) => value?.endsWith("/" + id);
    const actions = assessment.actions.filter(matches);
    const publications = assessment.publications.filter(matches);
    const accepted = assessment.accepted.filter((a) => relevant(a.id));
    const issues = assessment.issues.filter((i) => i.code === "unavailable" || relevant(i.id));
    if (actions.length || publications.length || accepted.length || issues.length) {
      output({
        window,
        observedAt: assessment.observedAt,
        receipt,
        actions,
        publications,
        accepted,
        issues,
        delivered: assessment.delivered.some(relevant),
      });
      if (actions.length || publications.length || accepted.length) {
        found = true;
      }
    }
  }
  if (!found) {
    throw Error("NO_EVIDENCE");
  }
}

async function retire(report: Report, input: Snapshot) {
  // One transaction for a whole hour. Never walk or delete tenant history.
  const receipts = input.accepted.filter(
    (r) => r.kind !== "events" || r.details.scope === "INSTANCE",
  );
  if (receipts.some((r) => !r.retainUntil || r.retainUntil > fromEpochMilliseconds(Date.now()))) {
    throw Error("UNEXPIRED_HOUR");
  }
  if (!receipts.length) {
    return 0;
  }
  const client = new Client({
    types: businessPoolOptions.types,
    options: businessPoolOptions.options,
    connectionString: setting.parse(process.env.HISTORY_RETENTION_URL),
    application_name: "history-retention",
    connectionTimeoutMillis: 5000,
    statement_timeout: 60_000,
  });
  try {
    await client.connect();
    await client.query("BEGIN");
    const result = await client.query("SELECT audit.retire_history($1,$2::jsonb) AS removed", [
      report.window.instance,
      JSON.stringify(
        receipts.map(({ source, kind, eventId, digest }) => ({
          source,
          kind,
          id: eventId,
          digest,
        })),
      ),
    ]);
    if (Number(result.rows[0].removed) !== receipts.length) {
      throw Error("RETENTION_RECEIPT_MISMATCH");
    }
    await client.query("COMMIT");
    return receipts.length;
  } finally {
    await client.end();
  }
}

async function main() {
  const [command, start, endOrId, ...extra] = process.argv.slice(2);
  const mode = z.enum(["export", "verify", "samples", "inspect", "retire"]).parse(command);
  const env = config.parse(process.env);
  const instance = env.HISTORY_INSTANCE;
  const first = closedHour(instance, setting.parse(start));
  const bucket = (name: string) =>
    new LockedBucket(name, env.HISTORY_BUCKET_OWNER, env.HISTORY_RETENTION_DAYS, mode === "export");
  const archive = bucket(env.HISTORY_BUCKET);
  const reports = bucket(env.HISTORY_REPORT_BUCKET);
  if (extra.length) {
    throw Error("INVALID_ARGUMENTS");
  }
  if (mode === "samples") {
    if (endOrId) {
      throw Error("INVALID_ARGUMENTS");
    }
    const rows = await confirmed(archive, first);
    for (const { row } of rows) {
      const { action, result, scope, accessChanges, phase } = row.details;
      output({
        window: first,
        kind: row.kind,
        source: row.source,
        eventId: row.eventId,
        occurredAt: row.occurredAt,
        action,
        result,
        scope,
        phase,
        operations: accessChanges?.map((change) => change.type),
      });
    }
    output({ window: first, archived: rows.length });
    return;
  }
  if (mode === "inspect") {
    return inspect(first, archive, reports, identity.shape.eventId.parse(endOrId));
  }
  const db = {
    iam: setting.parse(process.env.HISTORY_IAM_URL),
    operations: setting.parse(process.env.HISTORY_OPERATIONS_URL),
    events: setting.parse(process.env.HISTORY_EVENTS_URL),
    audit: setting.parse(process.env.HISTORY_AUDIT_URL),
  };
  const end = instant(endOrId ?? first.to);
  const count = Number(epochMicroseconds(end) - epochMicroseconds(first.from)) / (hour * 1000);
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 24 ||
    end > fromEpochMilliseconds(Date.now()) ||
    (mode === "retire" && count !== 1)
  ) {
    throw Error("INVALID_CLOSED_RANGE");
  }

  const windows = new Set<string>();
  for (let n = 0; n < count; n++) {
    windows.add(addMilliseconds(first.from, n * hour));
  }
  if (mode === "export") {
    try {
      for (const at of await delayed(db, instance, first.from, end)) {
        windows.add(at);
      }
    } catch {
      output({
        level: "critical",
        code: "LATE_INVENTORY_UNAVAILABLE",
        instance,
        from: first.from,
        to: end,
      });
      process.exitCode = 1;
    }
  }

  for (const at of windows) {
    const window = closedHour(instance, at);
    try {
      const input = await snapshot(db, window, env.HISTORY_EXTERNAL_DIRECTORY);
      const { assessment } = await assess(window, input, archive, {
        deliver: mode === "export",
        externalInventory: !!env.HISTORY_EXTERNAL_DIRECTORY,
      });
      output(telemetry(assessment));
      if (mode === "export") {
        // The report bucket is independent of evidence delivery, including on an outage.
        await reports.append(window, assessment);
      } else if (!(await hasConfirmedReport(reports, assessment))) {
        output({ ...window, level: "critical", code: "NO_MATCHING_CLEAN_REPORT" });
        process.exitCode = 1;
        continue;
      }
      if (blocking(assessment.issues)) {
        process.exitCode = 1;
        continue;
      }
      if (mode === "retire") {
        output({ ...window, retired: await retire(assessment, input) });
      }
    } catch {
      output({ ...window, level: "critical", code: "HISTORY_JOB_FAILED" });
      process.exitCode = 1;
    }
  }
}

main().catch(() => {
  // Driver diagnostics and command stderr can contain sensitive configuration.
  output({ level: "critical", code: "HISTORY_UNAVAILABLE" });
  process.exitCode = 1;
});
