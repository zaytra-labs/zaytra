import { readFile, stat } from "node:fs/promises";
import { Client } from "pg";
import { makeEventId } from "@zaytra/event-contracts";
import { z } from "zod";
import {
  entry,
  expectation,
  inPeriod,
  key,
  maxRows,
  period,
  publication,
  samePeriod,
  type Period,
  type Snapshot,
} from "./model.js";

export interface Databases {
  audit: string;
  events: string;
  iam: string;
  operations: string;
}

// These are independent, service-owned export views. The managed job has no
// service runtime, broker, mutation or workflow credentials.
async function read<T>(url: string, work: (client: Client) => Promise<T>) {
  const client = new Client({
    connectionString: url,
    application_name: "security-history",
    connectionTimeoutMillis: 5000,
    statement_timeout: 60_000,
    query_timeout: 65_000,
  });
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } finally {
    await client.end();
  }
}

function bounded<T>(rows: T[]) {
  if (rows.length > maxRows) {
    throw Error("HOUR_CAPACITY_EXCEEDED");
  }
  return rows;
}

export async function journal(client: Pick<Client, "query">, window: Period) {
  const { rows } = await client.query(
    `
    SELECT kind, source, event_id AS "eventId", digest, occurred_at AS "occurredAt",
           recorded_at AS "recordedAt", retain_until AS "retainUntil", details, unconfirmed
    FROM audit.security_history WHERE instance_id=$1 AND occurred_at >= $2 AND occurred_at < $3
    ORDER BY kind,source,event_id LIMIT $4`,
    [window.instance, window.from, window.to, maxRows + 1],
  );
  const unknown: string[] = [];
  const accepted = bounded(rows).map(
    ({ unconfirmed, occurredAt, recordedAt, retainUntil, ...data }) => {
      const record = entry.parse({
        ...data,
        occurredAt: occurredAt.toISOString(),
        recordedAt: recordedAt.toISOString(),
        retainUntil: retainUntil?.toISOString() ?? null,
      });
      if (unconfirmed) {
        unknown.push(key(record));
      }
      return record;
    },
  );
  return { accepted, unknown };
}

async function publications(client: Client, window: Period) {
  const { rows } = await client.query(
    `
    SELECT 'events' AS kind, source, event_id AS "eventId", digest, occurred_at AS "occurredAt",
           published_at AS "publishedAt", event_sequence AS sequence
    FROM public.audit_publications WHERE instance_id=$1 AND occurred_at >= $2 AND occurred_at < $3
    ORDER BY event_id LIMIT $4`,
    [window.instance, window.from, window.to, maxRows + 1],
  );
  return bounded(rows).map((row) =>
    publication.parse({
      ...row,
      publishedAt: row.publishedAt.toISOString(),
    }),
  );
}

export async function commands(
  client: Pick<Client, "query">,
  window: Period,
  source: "iam" | "operations",
) {
  const view = source === "iam" ? "iam.applied_commands" : "operations.applied_commands";
  const { rows } = await client.query(
    `
    SELECT command_id, command, group_id, organization_id, occurred_at, application_sequence, positions
    FROM ${view} WHERE occurred_at >= $1 AND occurred_at < $2 ORDER BY command_id,group_id LIMIT $3`,
    [window.from, window.to, maxRows + 1],
  );
  return bounded(rows).map((row) => {
    const scope = row.organization_id
      ? { organizationId: row.organization_id }
      : { instanceId: window.instance };
    const emitIdentity =
      "audit:v1:" + JSON.stringify([source, row.command_id, row.command, row.group_id]);
    return expectation.parse({
      kind: "events",
      source,
      eventId: makeEventId({ ...scope, emitIdentity }),
      occurredAt: row.occurred_at.toISOString(),
      application: { sequence: row.application_sequence, positions: row.positions },
    });
  });
}

// Read only independently supplied opaque references. GitHub, IdP and infrastructure
// evidence stays with its owner. No raw external log is a valid input.
export async function externalInventory(directory: string, window: Period) {
  const path = `${directory}/${window.instance}/${window.from}.json`;
  if ((await stat(path)).size > 32_000_000) {
    throw Error("INVENTORY_TOO_LARGE");
  }
  const document = z
    .strictObject({
      window: period,
      actions: z.array(expectation).max(maxRows),
    })
    .parse(JSON.parse(await readFile(path, "utf8")));
  if (!samePeriod(document.window, window) || !document.actions.every((a) => inPeriod(a, window))) {
    throw Error("INVENTORY_WINDOW_MISMATCH");
  }
  return document.actions;
}

export async function snapshot(
  db: Databases,
  window: Period,
  external?: string,
): Promise<Snapshot> {
  const result: Snapshot = {
    actions: [],
    publications: [],
    accepted: [],
    unknown: [],
    unavailable: [],
  };
  // Read upstream first. If a reader fails we still preserve the available journal.
  for (const owner of ["iam", "operations"] as const) {
    try {
      result.actions.push(...(await read(db[owner], (client) => commands(client, window, owner))));
    } catch {
      result.unavailable.push({ stage: "owner", code: "unavailable", id: owner });
    }
  }
  if (external) {
    try {
      result.actions.push(...(await externalInventory(external, window)));
    } catch {
      result.unavailable.push({ stage: "owner", code: "unavailable", id: "external" });
    }
  }
  try {
    result.publications = await read(db.events, (client) => publications(client, window));
  } catch {
    result.unavailable.push({ stage: "source", code: "unavailable" });
  }
  try {
    Object.assign(result, await read(db.audit, (client) => journal(client, window)));
  } catch {
    result.unavailable.push({ stage: "audit", code: "unavailable" });
  }
  return result;
}

// A closed action hour can still receive a late dispatch or acknowledgement.
// Revisit the original partition instead of moving a fact into the delivery hour.
export async function delayed(db: Databases, instance: string, from: string, to: string) {
  const dates = new Set<string>();
  for (const service of ["audit", "events"] as const) {
    const sql =
      service === "audit"
        ? `SELECT earlier.occurred_at FROM audit.security_history s
         CROSS JOIN LATERAL (VALUES (s.occurred_at), (s.related_at)) earlier(occurred_at)
         WHERE s.instance_id=$1 AND s.recorded_at >= $2 AND s.recorded_at < $3 AND earlier.occurred_at < $2`
        : "SELECT occurred_at::timestamptz FROM public.audit_publications WHERE instance_id=$1 AND published_at >= $2 AND published_at < $3 AND occurred_at::timestamptz < $2";
    const { rows } = await read(db[service], (client) =>
      client.query(
        `SELECT DISTINCT date_trunc('hour', occurred_at, 'UTC') AS at FROM (${sql}) a LIMIT 1001`,
        [instance, from, to],
      ),
    );
    if (rows.length > 1000) {
      throw Error("LATE_WINDOW_CAPACITY_EXCEEDED");
    }
    for (const row of rows) {
      dates.add(row.at.toISOString());
    }
  }
  return [...dates].sort();
}
