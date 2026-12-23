import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { LimitsService, PolicyStore, type Snapshot } from "zaytra/limits";
import { createExport } from "../services/reports/src/export.js";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { LedgerRepository } from "../services/billing/src/repositories/LedgerRepository.js";
import { MockProvider } from "../services/billing/src/provider/MockProvider.js";
import type { Command, Notice } from "../services/billing/src/contracts.js";

const connectionString = process.env.BILLING_TEST_DATABASE_URL;
test(
  "SC-b4pg durable page, notification, command and provider receipts",
  { skip: !connectionString },
  async () => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    const rollback = new Error("Discard the fixture schema");
    try {
      const ddl = await readFile(
        new URL(
          "../services/billing/migrations/domains/0000_billing/0000_billing__ledger.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await drizzle(client).transaction(async (tx) => {
        const existing = await tx.execute(sql`select 1 from pg_namespace where nspname='billing'`);
        assert.equal(existing.rows.length, 0, "Use a disposable empty PostgreSQL database");
        await tx.execute(sql.raw(ddl.split("-- Down Migration")[0]!));
        const db = tx as unknown as NodePgDatabase;
        class LocalLedger extends LedgerRepository {
          protected override get connection() {
            return db;
          }
        }
        const ledger = new LocalLedger();
        const target = { instance: "demo", org: randomUUID() };
        const first: Notice = { ...target, source: "mock", id: "first" };
        const concurrent: Notice = { ...target, source: "mock", id: "second" };
        await ledger.receive([first]);
        await ledger.advance(target.instance, target.org);
        // A restart after persisting the next page, before advancing the cursor, may enqueue it again.
        await ledger.receive([concurrent]);
        const restarted = new LocalLedger();
        assert.equal(await restarted.cursor(target.instance), target.org);
        assert.deepEqual(await restarted.unfinished(target.instance, null), [target.org]);
        assert.deepEqual(await restarted.unfinished(target.instance, target.org), []);
        assert.deepEqual(await restarted.receive([first, concurrent]), [first, concurrent]);
        const { account, notices } = await restarted.load(target);
        assert.equal(notices.length, 2);
        await restarted.advance(target.instance, null);
        assert.equal(await ledger.cursor(target.instance), null);
        const provider = new MockProvider(db, "http://127.0.0.1:10103");
        const create = await ledger.resolve(
          target,
          {
            kind: "customer",
            owner: "owner",
            email: "owner@example.test",
            creationKey: account.creationKey,
          },
          "create",
        );
        const lost = await provider.apply(create);
        const pending = await restarted.pending(target);
        assert.deepEqual(pending, create);
        const retry = await provider.apply(pending!);
        assert.deepEqual(retry, lost);
        await restarted.settle(pending!, { ok: true, result: retry });
        assert.equal(await ledger.pending(target), null);
        const next = await ledger.resolve(
          target,
          {
            kind: "customer",
            owner: "new",
            email: "new@example.test",
            creationKey: account.creationKey,
          },
          "transfer",
        );
        assert.deepEqual(await provider.apply(next), lost);
        await ledger.settle(next, { ok: true, result: lost });
        await provider.apply(create);
        assert.equal((await provider.current(target))?.ownerId, "new");
        const event = {
          id: "provider-event",
          organizationId: target.org,
          price: "pro-monthly",
          chargeId: "midnight",
          subscriptionId: "one",
          chargedAt: "2026-03-20T00:00:00.000500Z",
          through: "2026-04-20T00:00:00Z",
          amountMinor: 2900,
          status: "paid" as const,
        };
        await provider.record(target.instance, event);
        await provider.record(target.instance, event);
        const other = { ...target, org: randomUUID() };
        assert.ok(create.action.kind === "customer");
        await provider.apply({
          ...other,
          action: { ...create.action, creationKey: randomUUID() },
          commandKey: "create-other",
        });
        await provider.record(other.instance, { ...event, organizationId: other.org });
        await provider.record(other.instance, {
          ...event,
          organizationId: other.org,
          id: "earlier",
          chargeId: "earlier",
          chargedAt: "2026-02-20T00:00:00Z",
          through: "2026-03-20T00:00:00Z",
          price: "trial",
          amountMinor: 100,
        });
        const otherCustomer = await provider.current(other);
        assert.equal(otherCustomer?.subscriptions[0]?.price, event.price);
        assert.equal(otherCustomer?.charges[0]?.price, "trial");
        const adjust: Command = {
          ...target,
          action: { kind: "adjust", chargeId: event.chargeId },
          commandKey: "correct",
        };
        assert.equal((await provider.apply(adjust)).adjustment, "refunded");
        await provider.apply(adjust);
        await provider.record(target.instance, { ...event, id: "late" });
        await provider.apply({ ...adjust, commandKey: "different-event-same-charge" });
        assert.equal((await tx.execute(sql`select * from billing.mock_adjustment`)).rows.length, 1);
        const customer = await provider.current(target);
        assert.equal(customer?.charges.length, 1);
        assert.equal((await provider.current(other))?.charges[1]?.status, "paid");
        assert.equal(customer?.charges[0]?.status, "refunded");
        assert.equal(customer?.charges[0]?.chargedAt, event.chargedAt);
        const due = { ...event, id: "due", chargeId: "pending", status: "due" as const };
        await provider.record(target.instance, due);
        const payment = await provider.issue(target, "new", "payment", randomUUID(), [
          due.chargeId,
        ]);
        const token = new URL(payment.url).pathname.split("/").at(-1)!;
        await provider.record(target.instance, {
          ...due,
          id: "due2",
          chargeId: "pending2",
          subscriptionId: "two",
        });
        await assert.rejects(
          provider.issue(target, "new", "payment", randomUUID(), [due.chargeId]),
        );
        await provider.redeem(token);
        await provider.redeem(token);
        const current = await provider.current(target);
        assert.equal(current?.charges.find((c) => c.id === "pending")?.status, "paid");
        assert.equal(current?.charges.find((c) => c.id === "pending2")?.status, "due");
        await ledger.receive([{ ...target, source: "mock", id: "arrived-during-read" }]);
        await ledger.complete(account, {}, notices, lost.customerId, "new", {
          profile: "free",
          version: "v1",
          lifecycle: "ACTIVE",
          balanceMinor: 2900,
          monthlyMinor: 5800,
          status: "active",
          synchronized: true,
          review: [],
          paidThrough: null,
          payoutMinor: 2900,
          subscriptions: 2,
        });
        assert.deepEqual(await restarted.receive([first]), []);
        assert.deepEqual(await restarted.unfinished(target.instance, null), [target.org]);
        const remaining = await restarted.load(target);
        assert.equal(remaining.account.customerId, lost.customerId);
        assert.deepEqual(
          remaining.notices.map((n) => n.id),
          ["arrived-during-read"],
        );
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await client.end();
    }
  },
);

test(
  "SC-r4gt report gate protects new writes and preserves a committed receipt",
  { skip: !connectionString },
  async () => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    const rollback = new Error("Discard the fixture schema");
    try {
      const ddl = await readFile(
        new URL(
          "../services/reports/migrations/domains/0000_reports/0000_reports__exports.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await drizzle(client).transaction(async (tx) => {
        const existing = await tx.execute(sql`select 1 from pg_namespace where nspname='reports'`);
        assert.equal(existing.rows.length, 0, "Use a disposable empty PostgreSQL database");
        await tx.execute(sql.raw(ddl.split("-- Down Migration")[0]!));
        const db = tx as unknown as NodePgDatabase;
        const limits = new LimitsService("reports", [
          {
            key: "reports.exports",
            kind: "GATE",
            scope: "organization",
            checkedAt: "Export",
            capabilityStatus: "AVAILABLE",
            default: { kind: "GATE", value: false },
          },
        ]);
        const store = new PolicyStore(db, limits);
        const organizationId = randomUUID();
        const request = { organizationId, actor: "owner", commandKey: "first" };
        const snapshot: Snapshot = {
          scope: "organization",
          service: "reports",
          revision: 1,
          target: organizationId,
          limits: { "reports.exports": { kind: "GATE", value: true } },
        };
        await assert.rejects(createExport(db, limits, request), /POLICY_UNAVAILABLE/);
        await store.install(snapshot, "organization", organizationId);
        const csv = await createExport(db, limits, request);
        assert.equal(csv, "organization,previous_exports\n" + organizationId + ",0");
        await store.install(
          {
            ...snapshot,
            revision: 2,
            limits: { "reports.exports": { kind: "GATE", value: false } },
          },
          "organization",
          organizationId,
        );
        assert.equal(await createExport(db, limits, request), csv);
        await assert.rejects(
          createExport(db, limits, { ...request, commandKey: "second" }),
          /FEATURE_DISABLED/,
        );
        await assert.rejects(
          createExport(db, limits, { ...request, actor: "someone-else" }),
          /FEATURE_DISABLED/,
        );
        assert.equal((await tx.execute(sql`select * from reports.export`)).rows.length, 1);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await client.end();
    }
  },
);
