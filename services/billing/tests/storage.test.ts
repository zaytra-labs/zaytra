import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { businessPoolOptions } from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { Store } from "../src/store.js";
import { config, paid, current, policy } from "./fixture.js";

// Use a dedicated fresh PostgreSQL test database. All changes roll back, including DDL.
test(
  "SC-t6p2 detached accounting retains the original platform command across a refund",
  { skip: !process.env.BILLING_TEST_DATABASE_URL },
  async () => {
    const pool = new pg.Pool({
      ...businessPoolOptions,
      max: 1,
      connectionString: process.env.BILLING_TEST_DATABASE_URL,
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const schema = await client.query("select to_regnamespace('billing') as existing");
      assert.equal(schema.rows[0].existing, null, "Expected a fresh database");
      await client.query(
        await readFile(
          new URL(
            "../migrations/domains/0000_foundation/0000_foundation__schema.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await client.query(
        await readFile(
          new URL(
            "../migrations/domains/0000_foundation/0001_foundation__plan_changes.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const store = new Store(drizzle(client), "one");
      await store.issue("single-use", "org", "owner", "debt");
      assert.deepEqual(await store.redeem("single-use"), {
        org: "org",
        owner_id: "owner",
        debt_hash: "debt",
      });
      assert.equal(await store.redeem("single-use"), undefined);
      const e = { id: "e1", customer: "c", type: "paid" };
      assert.equal(await store.receive(e), null);
      await store.reserve("org");
      await store.bind("org", "c");
      assert.equal(await store.receive(e), "org");
      await store.receive({ ...e, id: "e2" });
      const ids = (await store.syncBatch("c")).events;
      assert.equal(ids.length, 2);
      const data = paid();
      const observed = { ...current };
      const record = () => store.record(config, "org", "c", ids, data, observed);
      await client.query("SAVEPOINT before_post");
      await record();
      await client.query("ROLLBACK TO before_post");
      assert.equal((await store.details("org")).credits, "0");
      assert.equal((await store.syncBatch("c")).events.length, 2);
      const { command } = (await record())!;
      assert.equal((await store.details("org")).credits, "10");
      assert.deepEqual((await store.account("org"))?.pending, command);
      await assert.rejects(record());
      const detached = { ...config, platform: "detached" as const };
      assert.equal(await store.record(detached, "org", "c", ids, data, null), null);
      assert.equal((await store.details("org")).credits, "10");
      assert.equal((await store.details("other")).credits, "0");
      data.purchases[0]!.refunds.push({ id: "refund", amount: "1200" });
      const retired = { ...detached, plans: config.plans.filter((p) => p.kind !== "credits") };
      const replay = () => store.record(retired, "org", "c", [], data, null);
      await replay();
      await replay();
      const details = await store.details("org");
      assert.equal(details.credits, "0");
      assert.deepEqual(details.account?.review, ["credits"]);
      assert.equal(details.purchases[0]?.refunded, "1200");
      assert.deepEqual(details.account?.pending, command);
      await store.confirm("org", command.input.commandKey);
      observed.profile = policy("v2").profile;
      assert.equal(await record(), null);
      assert.equal((await store.account("org"))?.pending, null);
      assert.equal((await store.details("org")).credits, "0");
      assert.deepEqual((await store.syncBatch("c")).events, []);
      const held = { ...observed, billingHold: true };
      await store.receive({ ...e, id: "newer", type: "invoice.payment_failed" });
      assert.equal(await store.record(config, "org", "c", [], data, held), null);
      assert.equal((await store.account("org"))?.pending, null);
      assert.deepEqual((await store.syncBatch("c")).events, ["newer"]);
      const released = await store.record(config, "org", "c", ["newer"], data, held);
      assert.equal(released?.command.name, "iam.clearHold");

      await store.confirm("org", released!.command.input.commandKey, {
        ok: false,
        error: "FORBIDDEN",
      });
      assert.equal((await store.account("org"))?.pending, null);
      assert.equal(await store.record(config, "org", "c", [], data, held), null);
      assert.deepEqual((await store.account("org"))?.review, ["FORBIDDEN"]);
      await store.retry("org");
      const retried = await store.record(config, "org", "c", [], data, held);
      assert.equal(retried?.command.name, "iam.clearHold");
      assert.notEqual(retried?.command.input.commandKey, released?.command.input.commandKey);

      const delta = new Store(drizzle(client), "delta");
      await delta.reserve("a");
      await delta.bind("a", "buyer", "finance@example.test");
      assert.equal((await delta.account("a"))?.billing_email, "finance@example.test");
      assert.equal((await delta.syncBatch("buyer")).full, true);
      const partial = paid();
      partial.purchases[0]!.refunds.push({ id: "r1", amount: "200" });
      await delta.record(detached, "a", "buyer", [], partial, null);
      assert.equal((await delta.syncBatch("buyer")).full, false);
      for (const id of ["evt1", "evt2"]) {
        await delta.receive({
          id,
          type: "invoice.paid",
          customer: "buyer",
          change: { kind: "purchase", id: "inv1" },
        });
      }
      const batch = await delta.syncBatch("buyer");
      assert.deepEqual(batch.events, ["evt1", "evt2"]);
      assert.equal(batch.changes[0]?.kind, "purchase");
      assert.equal(batch.full, false);
      const state = { ...paid(), purchases: [], overdue: true };
      const next = await delta.record(config, "a", "buyer", batch.events, state, observed, false);
      assert.equal(next?.command.name, "iam.setHold");
      assert.deepEqual((await delta.account("a"))?.purchase_reviews.inv1?.reasons, [
        "partial-refund:inv1",
      ]);
      assert.equal((await delta.details("a")).credits, "10");
      assert.deepEqual((await delta.syncBatch("buyer")).events, []);
      await delta.confirm("a", next!.command.input.commandKey);
      partial.purchases[0]!.refunds.push({ id: "r2", amount: "1000" });
      await delta.record(detached, "a", "buyer", [], partial, null, false);
      assert.deepEqual((await delta.account("a"))?.purchase_reviews, {});
      assert.equal((await delta.details("a")).credits, "0");
      await client.query(
        "UPDATE billing.accounts SET audited_at=now()-interval '25 hours' WHERE scope='delta'",
      );
      assert.equal((await delta.syncBatch("buyer")).full, true);

      // A late lifecycle event re-evaluates local evidence even without a payment webhook.
      const late = new Store(drizzle(client), "late");
      await late.reserve("a");
      await late.bind("a", "original");
      const history = paid();
      history.subscriptions = [];
      await late.record(config, "a", "original", [], history, observed);
      assert.equal((await late.details("a")).credits, "10");
      const window = { requestId: "req", organizationId: "a" };
      await late.notice("a", {
        eventId: "delete",
        eventType: "organization.deletionRequested",
        payload: { ...window, lifecycleGeneration: 1, cutoffAt: "2025-12-29T00:00:00Z" },
      } as never);
      await late.notice("a", {
        eventId: "restore",
        eventType: "organization.restored",
        payload: { ...window, lifecycleGeneration: 2, restoredAt: "2026-01-02T00:00:00Z" },
      } as never);
      const restored = { ...observed, org: { ...observed.org, lifecycleGeneration: 2 } };
      const noPayments = { purchases: [], subscriptions: [], overdue: false };
      await late.record(config, "a", "original", [], noPayments, restored, false);
      await late.record(config, "a", "original", [], noPayments, restored, false);
      assert.equal((await late.details("a")).credits, "0");
      assert.deepEqual((await late.account("a"))?.review, ["DELETION_PAYMENT:inv1"]);

      const paddle = new Store(drizzle(client), "paddle");
      const configPaddle = { ...config, provider: "paddle" as const };
      await paddle.reserve("a");
      await paddle.bind("a", "original");
      assert.deepEqual(await paddle.checkouts.claim("a", "original", "key", "pro", 3, "req"), {
        attempt: { kind: "new" },
        quantity: 3,
      });
      assert.deepEqual(await paddle.checkouts.claim("a", "original", "key", "pro", 4, "req"), {
        attempt: { kind: "recover" },
        quantity: 3,
      });
      await assert.rejects(
        paddle.checkouts.claim("a", "original", "key", "credits"),
        /CHECKOUT_CLOSED/,
      );
      assert.deepEqual(await paddle.checkouts.find("original", "key"), {
        id: null,
        quantity: 3,
        closed: false,
      });
      assert.equal(await paddle.checkouts.find("changed", "key"), null);
      await paddle.checkouts.link("a", "original", "key", "inv1");
      assert.deepEqual(await paddle.checkouts.claim("a", "original", "key", "pro"), {
        attempt: { kind: "linked", id: "inv1" },
        quantity: 3,
      });
      // Credit purchases and age do not hide an attempt that can still be paid.
      await client.query(
        "UPDATE billing.checkouts SET created_at=now()-interval '3 days' WHERE scope='paddle'",
      );
      assert.deepEqual(await paddle.checkouts.unsettled("original", ["pro"]), [
        { id: "inv1", key: "key" },
      ]);
      assert.deepEqual(await paddle.checkouts.unsettled("original", ["other"]), []);
      await client.query("UPDATE billing.checkouts SET created_at=now() WHERE scope='paddle'");
      const [recent] = await paddle.checkouts.recent("original");
      assert.equal(recent?.requestId, "req");
      assert.equal(recent?.quantity, 3);
      assert.deepEqual(await paddle.checkouts.recent("changed"), []);
      await paddle.checkouts.link("a", "original", "key", "inv1");
      assert.deepEqual(await paddle.checkouts.open("original"), ["inv1"]);
      const changed = {
        id: "event",
        transactionId: "inv1",
        type: "transaction.completed",
        customer: "changed",
      };
      assert.equal(await paddle.receive(changed), "a");
      assert.equal(await paddle.receive(changed), "a");
      assert.deepEqual((await paddle.syncBatch("original")).events, ["event"]);
      assert.equal((await paddle.details("a")).checkoutMismatch, true);
      await paddle.reserve("b");
      await paddle.bind("b", "changed");
      const misplaced = {
        ...paid(),
        references: [
          {
            transactionId: "inv1",
            customer: "changed",
            settlement: "paid" as const,
            subscriptionId: "s1",
          },
          { subscriptionId: "s1", customer: "changed" },
        ],
      };
      assert.equal(
        await paddle.record(configPaddle, "b", "changed", [], misplaced, observed),
        null,
      );
      const other = await paddle.details("b");
      assert.equal(other.credits, "0");
      assert.equal(other.checkoutMismatch, true);
      assert.deepEqual(other.purchases, []);
      assert.deepEqual(other.account?.subscriptions, []);
      // An excluded subscription cannot select a profile, including a downgrade to free.
      assert.equal(other.account?.desired_profile, null);
      assert.equal(other.account?.pending, null);
      assert.ok(other.account?.review.includes("customer-mismatch"));

      await paddle.reserve("c");
      await paddle.bind("c", "buyer");
      await paddle.checkouts.claim("c", "buyer", "valid", "credits");
      await paddle.checkouts.link("c", "buyer", "valid", "txn-paid");
      const settled = paid();
      const purchase = settled.purchases[0]!;
      purchase.id = "txn-paid";
      purchase.paidAt = null;
      settled.references = [
        {
          transactionId: purchase.id,
          customer: "buyer",
          settlement: "paid" as const,
          checkoutKey: "valid",
        },
      ];
      const sync = () => paddle.record(configPaddle, "c", "buyer", [], settled, observed);
      await sync();
      assert.deepEqual(await paddle.checkouts.open("buyer"), []);
      assert.equal((await paddle.details("c")).purchases[0]?.paidAt, null);
      const captured = "2026-01-03T00:00:00.000Z";
      purchase.paidAt = captured;
      await sync();
      purchase.paidAt = null;
      await sync();
      const latest = await paddle.details("c");
      assert.equal(new Date(latest.purchases[0]!.paidAt!).toISOString(), captured);
      assert.equal(latest.credits, "10");
      assert.equal(latest.checkoutMismatch, false);

      const plans = new Store(drizzle(client), "plans");
      await plans.reserve("a");
      await plans.bind("a", "buyer");
      const graced = { ...detached, overdue: { graceDays: 7, action: "free" as const } };
      const unpaid = { ...paid(), overdue: true };
      await plans.record(graced, "a", "buyer", [], unpaid, null);
      const since = (await plans.account("a"))?.overdue_since;
      assert.ok(since);
      await plans.record(graced, "a", "buyer", [], unpaid, null);
      const debtor = await plans.account("a");
      assert.deepEqual(debtor?.overdue_since, since);
      assert.equal(debtor?.desired_profile, "v2");
      await client.query(
        "UPDATE billing.accounts SET overdue_since=now()-interval '8 days' WHERE scope='plans'",
      );
      await plans.record(graced, "a", "buyer", [], unpaid, null);
      assert.equal((await plans.account("a"))?.desired_profile, "free");
      assert.equal((await plans.account("a"))?.overdue, true);
      await plans.record(graced, "a", "buyer", [], paid(), null);
      assert.equal((await plans.account("a"))?.overdue_since, null);
      assert.equal((await plans.account("a"))?.desired_profile, "v2");
      assert.equal(await plans.hasPurchase("a", "inv1"), true);
      assert.equal(await plans.hasPurchase("b", "inv1"), false);
      assert.equal(await plans.acquire("a", "one"), true);
      assert.equal(await plans.acquire("a", "two"), false);
      assert.equal(await plans.renew("a", "two"), false);
      await plans.release("a", "two");
      assert.equal(await plans.renew("a", "one"), true);
      await client.query(
        "UPDATE billing.accounts SET lease_until=now()-interval '1 second' WHERE scope='plans'",
      );
      assert.equal(await plans.acquire("a", "two"), true);
      assert.equal(await plans.renew("a", "one"), false);
      await plans.release("a", "two");
      const change = {
        subscription: "s1",
        from: "pro",
        to: "lite",
        at: new Date(Date.now() + 86400000).toISOString(),
        requestedAt: new Date().toISOString(),
      };
      await plans.planChange("a", change);
      const repriced = paid();
      repriced.subscriptions[0]!.prices = ["lite"];
      await plans.record(graced, "a", "buyer", [], repriced, null);
      assert.deepEqual((await plans.account("a"))?.subscriptions[0]?.prices, ["pro"]);
      assert.deepEqual((await plans.account("a"))?.plan_change, change);
      // The provider applied a downgrade whose request had failed some time before.
      const failedAt = new Date(Date.now() - 3600000).toISOString();
      await plans.planChange("a", { ...change, requestedAt: failedAt, removedAt: failedAt });
      await plans.record(graced, "a", "buyer", [], repriced, null);
      assert.deepEqual((await plans.account("a"))?.subscriptions[0]?.prices, ["pro"]);
      assert.deepEqual((await plans.account("a"))?.plan_change, {
        ...change,
        requestedAt: failedAt,
        removed: [],
      });
      await plans.planChange("a", { ...change, at: "2026-01-01T00:00:00Z" });
      await plans.record(graced, "a", "buyer", [], repriced, null);
      assert.deepEqual((await plans.account("a"))?.subscriptions[0]?.prices, ["lite"]);
      assert.equal((await plans.account("a"))?.plan_change, null);
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await pool.end();
    }
  },
);
