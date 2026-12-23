import { parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { OrganizationCreateDocument, UpdateMembersDocument } from "../../codegen/graphql.js";
import { test } from "../../fixtures/api.js";
import { connectDatabase, query } from "../../fixtures/database.js";
import { graphql } from "../../fixtures/graphql.js";
import { platformUser } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

// Run alone on the disposable multi-replica E2E topology with the reference service installed.
const origins = [...new Set((process.env.M4_MOCK_ORIGINS ?? "").split(",").filter(Boolean))];
const secret = process.env.M4_MOCK_SECRET;
test.skip(!origins.length, "Optional billing overlay and dedicated replica topology required");

type Sample = {
  permits: number;
  running: number;
  peakPartition: number;
  backlog: number;
  active: number;
};
const sampleQuery = `WITH queue AS (
  SELECT workflow_uuid,queue_partition_key,attributes->>'zaytraOperation' AS operation,
    queue_name,status FROM dbos.workflow_status WHERE status IN ('PENDING','ENQUEUED')
), running AS (
  SELECT queue_partition_key,count(*)::int AS n FROM queue WHERE status='PENDING'
    AND queue_name='aggregate_mutations' GROUP BY queue_partition_key
), outstanding AS (
  SELECT workflow_id FROM workflow_runtime.integration_admission WHERE settled_at IS NULL
)
SELECT (SELECT count(*)::int FROM outstanding) permits,
  (SELECT coalesce(sum(n),0)::int FROM running) running,
  (SELECT coalesce(max(n),0) FROM running) AS "peakPartition",
  (SELECT count(*)::int FROM queue WHERE operation IN ('iam.dispatchHoldGlobal','operations.dispatchAssignmentGlobal')) AS backlog,
  (SELECT count(*)::int FROM queue q JOIN outstanding p ON p.workflow_id=q.workflow_uuid) AS active`;

async function batches<T>(n: number, size: number, work: (i: number) => Promise<T>) {
  const values: T[] = [];
  for (let start = 0; start < n; start += size) {
    values.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(size, n - start) }, (_, i) => work(start + i)),
      )),
    );
  }
  return values;
}

zaytraTest(
  {
    sc: "SC-b4mx",
    surfaces: ["Mutation.organizationCreate", "Mutation.organizationUpdate"],
    aspect: "happy-path",
    title: "real interactive mutations progress with and without a saturated integration budget",
  },
  async ({ request, endpoints }, info) => {
    test.setTimeout(900_000);
    expect(origins.length).toBeGreaterThanOrEqual(2);
    for (const origin of origins) {
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    }
    expect(secret?.length).toBeGreaterThanOrEqual(32);
    const { business, zaytra_dbos } = endpoints.databases;
    const users = await batches(104, 4, async () => {
      const { auth, user } = await platformUser(request, endpoints);
      await query(business, "UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [
        parseGlobalId(user.id).id,
      ]);
      const result = await graphql(
        request,
        endpoints.gateway,
        OrganizationCreateDocument,
        {
          input: { name: "load-" + randomUUID(), displayName: "Admission test" },
        },
        auth,
      );
      expect(result.organizationCreate.userErrors).toEqual([]);
      const id = result.organizationCreate.organization!.id;
      const update = async (label: string) => {
        const start = performance.now();
        const { organizationUpdate } = await graphql(
          request,
          endpoints.gateway,
          UpdateMembersDocument,
          { id, operations: { fields: { displayName: label } } },
          { ...auth, "x-organization-id": id },
        );
        expect(organizationUpdate.userErrors).toEqual([]);
        expect(organizationUpdate.operationResults.every((o) => o.applied)).toBe(true);
        return performance.now() - start;
      };
      return { org: parseGlobalId(id).id, update };
    });
    const targets = users.slice(0, 64).map((u) => u.org);
    const interactive = users.slice(64);
    await expect
      .poll(
        async () =>
          (
            await query(
              business,
              "select count(*)::int n from billing.mock_customer where org=any($1::uuid[]) and state='active'",
              [targets],
            )
          )[0].n,
        { timeout: 360000 },
      )
      .toBe(targets.length);

    const sampler = await connectDatabase(zaytra_dbos);
    const barrier = await connectDatabase(business);
    const samples: Sample[] = [];
    const sample = async () => {
      const {
        rows: [row],
      } = await sampler.query<Sample>(sampleQuery);
      samples.push(row!);
      return row!;
    };
    const submit = (phase: string) =>
      Promise.all(interactive.map(({ update }, i) => update(phase + " " + i)));
    let poll = true;
    const monitor = (async () => {
      while (poll) {
        await sample();
        await delay(40);
      }
    })();
    try {
      // Hold only fixture rows until the entire interactive queue has started. This proves there
      // are no statically reserved slots for integrations even on a very fast development host.
      await barrier.query("BEGIN");
      await barrier.query(
        "SELECT id FROM iam.organization WHERE id=ANY($1::uuid[]) FOR NO KEY UPDATE",
        [interactive.map((u) => u.org)],
      );
      const idle = submit("idle");
      try {
        await expect
          .poll(async () => (await sample()).running, { timeout: 15000, intervals: [50, 100] })
          .toBe(32);
        expect((await sample()).permits).toBe(0);
      } finally {
        await barrier.query("ROLLBACK");
        await idle;
      }
      const baseline = await submit("baseline");
      const start = Date.now();
      const events = targets.map((organizationId) => ({
        id: randomUUID(),
        organizationId,
        subscriptionId: randomUUID(),
        chargeId: randomUUID(),
        price: "pro-monthly",
        amountMinor: 2900,
        status: "due",
        chargedAt: new Date(start).toISOString(),
        through: new Date(start + 86400000).toISOString(),
      }));
      const notify = async (i: number, replica: number) => {
        const response = await request.post(origins[replica % origins.length] + "/mock/webhooks", {
          headers: { authorization: "Bearer " + secret },
          data: events[i],
        });
        expect(response.status()).toBe(202);
      };
      // These are disjoint from the interactive tenants. Keep the first eight holds pending
      // while the other callers build up a durable backlog on different replicas.
      await barrier.query("BEGIN");
      await barrier.query(
        "SELECT id FROM iam.organization WHERE id=ANY($1::uuid[]) FOR NO KEY UPDATE",
        [targets],
      );
      let mixed: number[] = [];
      let queued = 0;
      try {
        await batches(events.length, 16, (i) => notify(i, i));
        await notify(0, 1);
        await expect
          .poll(
            async () => {
              const row = await sample();
              return row.active === 8 && row.backlog > 8;
            },
            { timeout: 30000 },
          )
          .toBe(true);
        mixed = await submit("busy");
        const during = await sample();
        expect(during.permits).toBe(8);
        queued = during.backlog - during.active;
        expect(queued).toBeGreaterThan(0);
      } finally {
        await barrier.query("ROLLBACK");
      }
      await expect
        .poll(
          async () =>
            (
              await query(
                business,
                `select count(*)::int n from iam.organization
      where id=any($1::uuid[]) and holds#>>'{BILLING,active}'='true'
      and holds#>>'{BILLING,generation}'='1'`,
                [targets],
              )
            )[0].n,
          { timeout: 180000 },
        )
        .toBe(targets.length);
      await expect
        .poll(
          async () => {
            const row = await sample();
            return row.backlog + row.permits;
          },
          { timeout: 180000 },
        )
        .toBe(0);
      expect(
        (
          await query(
            business,
            `select count(*)::int n from billing.command
      where org=any($1::uuid[]) and payload#>>'{action,kind}'='iam.setHold' and receipt is not null`,
            [targets],
          )
        )[0].n,
      ).toBe(targets.length);
      const p95 = (values: number[]) =>
        values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
      await info.attach("integration-admission.json", {
        contentType: "application/json",
        body: JSON.stringify({
          baselineP95ms: p95(baseline),
          mixedP95ms: p95(mixed),
          waitingAfterInteractive: queued,
          integrationDrainMs: Date.now() - start,
          samples,
        }),
      });
      expect(Math.max(...samples.map((s) => s.permits))).toBe(8);
      expect(Math.max(...samples.map((s) => s.running))).toBe(32);
      expect(Math.max(...samples.map((s) => s.peakPartition))).toBe(1);
    } finally {
      poll = false;
      try {
        await monitor;
      } finally {
        await Promise.all([sampler.end(), barrier.end()]);
      }
    }
  },
);
