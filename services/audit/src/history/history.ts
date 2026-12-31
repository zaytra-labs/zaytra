import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { z } from "zod";
import {
  evidenceBatch,
  expectation,
  fingerprint,
  inPeriod,
  issue,
  key,
  maxRows,
  period,
  publication,
  samePeriod,
  timestamp,
  version,
  type Period,
  type Snapshot,
  type Stored,
} from "./model.js";
import { blocking, reconcile, remaining } from "./reconcile.js";
import type { Archive } from "./s3.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const report = z.strictObject({
  schemaVersion: z.literal(1),
  window: period,
  observedAt: timestamp,
  coverage: digest,
  externalInventory: z.boolean(),
  actions: z.array(expectation),
  publications: z.array(publication),
  accepted: z.array(z.strictObject({ id: z.string().max(300), digest })),
  objects: z.array(version),
  issues: z.array(issue),
  delivered: z.array(z.string().max(300)),
  oldestMissingSeconds: z.number().int().nullable(),
  retentionHeadroomSeconds: z.number().int().nullable(),
});
export type Report = z.infer<typeof report>;

export async function confirmed(archive: Archive, window: Period) {
  const stored: Stored[] = [];
  for await (const { value, receipt } of archive.list(window)) {
    const batch = evidenceBatch.parse(value);
    if (!samePeriod(batch.window, window) || !batch.entries.every((e) => inPeriod(e, window))) {
      throw Error("ARCHIVE_SCOPE_MISMATCH");
    }
    for (const row of batch.entries) {
      stored.push({ row, receipt });
    }
    if (stored.length > maxRows) {
      throw Error("HOUR_CAPACITY_EXCEEDED");
    }
  }
  return stored;
}

function coverageOf(
  value: Pick<
    Report,
    "window" | "actions" | "publications" | "accepted" | "objects" | "externalInventory"
  >,
) {
  const { window, actions, publications, accepted, objects, externalInventory } = value;
  return fingerprint({ window, actions, publications, accepted, objects, externalInventory });
}

export async function* history(reports: Archive, window: Period) {
  for await (const { value, receipt } of reports.list(window)) {
    const assessment = report.parse(value);
    if (!samePeriod(assessment.window, window)) {
      throw Error("REPORT_SCOPE_MISMATCH");
    }
    if (assessment.coverage !== coverageOf(assessment)) {
      throw Error("INVALID_REPORT_COVERAGE");
    }
    yield { assessment, receipt };
  }
}

/** No side effects on service state. A repair can only append absent evidence.
 * Subsequent runs re-read every protected version, including late supplements. */
export async function assess(
  window: Period,
  snapshot: Snapshot,
  archive: Archive,
  options: { deliver: boolean; externalInventory: boolean },
) {
  let stored: Stored[] = [];
  let available = false;
  const delivered: string[] = [];
  try {
    stored = await confirmed(archive, window);
    available = true;
    if (options.deliver) {
      const absent = remaining(snapshot.accepted, stored);
      for (let offset = 0; offset < absent.length; offset += 500) {
        const batch = evidenceBatch.parse({
          schemaVersion: 1,
          window,
          entries: absent.slice(offset, offset + 500),
        });
        const receipt = await archive.append(window, batch);
        for (const row of batch.entries) {
          delivered.push(key(row));
          stored.push({ row, receipt });
        }
      }
      // Re-list after an append so a concurrent supplement cannot silently
      // introduce a duplicate, hide a receipt or change reported coverage.
      if (absent.length) {
        stored = await confirmed(archive, window);
      }
    }
  } catch {
    available = false;
  }
  const issues = reconcile(window, snapshot, stored, available);
  const observed = Date.now();
  const outstanding = remaining(snapshot.accepted, stored);
  let oldest: number | null = null;
  let headroom: number | null = null;
  for (const row of outstanding) {
    oldest = Math.max(oldest ?? 0, Math.floor((observed - Date.parse(row.recordedAt)) / 1000));
    if (row.retainUntil) {
      headroom = Math.min(
        headroom ?? Infinity,
        Math.floor((Date.parse(row.retainUntil) - observed) / 1000),
      );
    }
  }
  const objects = [
    ...new Map(
      stored.map(({ receipt }) => [receipt.versionId + ":" + receipt.hash, receipt]),
    ).values(),
  ].sort((a, b) => a.hash.localeCompare(b.hash));
  const accepted = snapshot.accepted.map((row) => ({ id: key(row), digest: row.digest }));
  const { actions, publications } = snapshot;
  const coverage = coverageOf({
    window,
    actions,
    publications,
    accepted,
    objects,
    externalInventory: options.externalInventory,
  });
  const assessment = report.parse({
    schemaVersion: 1,
    window,
    observedAt: fromEpochMilliseconds(observed),
    coverage,
    externalInventory: options.externalInventory,
    actions,
    publications,
    accepted,
    objects,
    issues,
    delivered,
    oldestMissingSeconds: oldest,
    retentionHeadroomSeconds: headroom,
  });
  return { assessment, stored };
}

export async function hasConfirmedReport(archive: Archive, current: Report) {
  if (blocking(current.issues)) {
    return false;
  }
  // S3 orders versions by object key. Read the entire interval, including previous exceptions.
  let latest: Report | undefined;
  for await (const { assessment } of history(archive, current.window)) {
    if (!latest || assessment.observedAt >= latest.observedAt) {
      latest = assessment;
    }
  }
  return !!latest && latest.coverage === current.coverage && !blocking(latest.issues);
}

export function telemetry(assessment: Report) {
  const counts: Record<string, number> = {};
  for (const { stage, code } of assessment.issues) {
    const name = stage + "." + code;
    counts[name] = (counts[name] ?? 0) + 1;
  }
  const level = assessment.issues.length ? "warning" : "info";
  return {
    ...assessment.window,
    level: blocking(assessment.issues) ? "critical" : level,
    expected: assessment.actions.length,
    published: assessment.publications.length,
    accepted: assessment.accepted.length,
    delivered: assessment.delivered.length,
    objects: assessment.objects.length,
    counts,
    oldestMissingSeconds: assessment.oldestMissingSeconds,
    retentionHeadroomSeconds: assessment.retentionHeadroomSeconds,
  };
}
