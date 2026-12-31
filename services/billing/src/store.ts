import { instantParam } from "@zaytra/drizzle-query";
import { Checkouts } from "./persistence/checkouts.js";
import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Config, Event, Snapshot, Change } from "./domain.js";
import { Ledger } from "./persistence/ledger.js";
import { canonical, fingerprint, ledgerContext, reconcile } from "./application/reconciliation.js";
import type { Purchase, PurchaseReviews } from "./domain.js";
import { keepPaidPlan, settle, type PlanChange } from "./application/scheduled.js";
import { key } from "./domain.js";
import { type Command, type Observation, type Receipt } from "./platform.js";

import type { IAM, Operations } from "@zaytra/broker-contracts";
import { remember, type History, type Fact } from "./lifecycle.js";

export interface Account {
  billing_email: string | null;
  ledger_context: string | null;
  purchase_reviews: PurchaseReviews;
  history: History | null;
  synchronized: boolean;
  managed: Operations.Override[];
  rejection: { fingerprint: string; error: string } | null;
  org: string;
  binding: string;
  customer: string | null;
  revision: string;
  pending: Command | null;
  review: string[];
  subscriptions: Snapshot["subscriptions"];
  desired_profile: string | null;
  overdue: boolean;
  overdue_since: string | null;
  plan_change: PlanChange | null;
  synced_at: string | null;
}

// Supply the current transactional connection for writes. No pooled writes inside a DBOS step.
export class Store {
  readonly checkouts: Checkouts;
  constructor(
    private db: Pick<NodePgDatabase, "execute">,
    readonly scope: string,
  ) {
    this.checkouts = new Checkouts(db, scope);
  }
  private async rows<T>(statement: SQL): Promise<T[]> {
    return (await this.db.execute(statement)).rows as T[];
  }
  async account(org: string) {
    return (
      await this.rows<Account>(sql`SELECT * FROM billing.accounts
      WHERE scope=${this.scope} AND org=${org}`)
    )[0];
  }
  async reserve(org: string) {
    await this.db.execute(sql`INSERT INTO billing.accounts(scope,org,binding)
      VALUES (${this.scope},${org},${key(this.scope, org)})
      ON CONFLICT (scope,org) DO NOTHING`);
    return (await this.account(org))!;
  }
  async acquire(org: string, token: string) {
    const rows = await this.rows(sql`UPDATE billing.accounts
      SET lease=${token},lease_until=now()+interval '60 seconds'
      WHERE scope=${this.scope} AND org=${org} AND (lease IS NULL OR lease_until<=now())
      RETURNING org`);
    return rows.length > 0;
  }
  async renew(org: string, token: string) {
    const rows = await this.rows(sql`UPDATE billing.accounts
      SET lease_until=now()+interval '60 seconds'
      WHERE scope=${this.scope} AND org=${org} AND lease=${token} RETURNING org`);
    return rows.length > 0;
  }
  async release(org: string, token: string) {
    await this.db.execute(sql`UPDATE billing.accounts SET lease=NULL,lease_until=NULL
      WHERE scope=${this.scope} AND org=${org} AND lease=${token}`);
  }
  async planChange(org: string, change: PlanChange | null) {
    await this.db.execute(sql`UPDATE billing.accounts
      SET plan_change=${change ? JSON.stringify(change) : null}::jsonb
      WHERE scope=${this.scope} AND org=${org}`);
  }
  async hasPurchase(org: string, purchase: string) {
    const rows = await this.rows(sql`SELECT 1 FROM billing.purchases
      WHERE scope=${this.scope} AND org=${org} AND purchase=${purchase}`);
    return rows.length > 0;
  }
  async issue(token: string, org: string, owner: string, debt: string) {
    await this.db.execute(sql`DELETE FROM billing.recovery WHERE expires_at <= now()`);
    await this.db
      .execute(sql`INSERT INTO billing.recovery(token_hash,scope,org,owner_id,debt_hash,expires_at)
      VALUES (${key(token)},${this.scope},${org},${owner},${debt},now()+interval '60 seconds')`);
  }
  async redeem(token: string) {
    const [ticket] = await this.rows<{ org: string; owner_id: string; debt_hash: string }>(
      sql`DELETE FROM billing.recovery WHERE scope=${this.scope} AND token_hash=${key(token)}
        AND expires_at>now() RETURNING org,owner_id,debt_hash`,
    );
    return ticket;
  }
  async cursor() {
    const [row] = await this.rows<{ cursor: string | null }>(
      sql`SELECT cursor FROM billing.scan WHERE scope=${this.scope}`,
    );
    return row?.cursor ?? null;
  }
  async advance(cursor: string | null) {
    await this.db
      .execute(sql`INSERT INTO billing.scan(scope,cursor) VALUES (${this.scope},${cursor})
      ON CONFLICT (scope) DO UPDATE SET cursor=excluded.cursor`);
  }
  async notice(org: string, event?: Fact, state?: IAM.OrganizationState) {
    if (event) {
      const digest = key(canonical(event));
      const saved = await this.rows(sql`INSERT INTO billing.notices(scope,event_id,org,digest)
        VALUES (${this.scope},${event.eventId},${org},${digest})
        ON CONFLICT (scope,event_id) DO UPDATE SET digest=excluded.digest
        WHERE billing.notices.org=excluded.org AND billing.notices.digest=excluded.digest RETURNING org`);
      if (!saved.length) {
        throw Error("Conflicting lifecycle event");
      }
    }
    await this.reserve(org);
    const [account] = await this.rows<Account>(sql`SELECT * FROM billing.accounts
      WHERE scope=${this.scope} AND org=${org} FOR UPDATE`);
    const history = remember(account!.history, state, event);
    await this.db.execute(sql`UPDATE billing.accounts SET history=${JSON.stringify(history)}::jsonb
      WHERE scope=${this.scope} AND org=${org}`);
    return !!account!.customer;
  }
  async retry(org: string) {
    await this.db.execute(sql`UPDATE billing.accounts SET rejection=NULL
      WHERE scope=${this.scope} AND org=${org}`);
  }
  async bind(org: string, customer: string, email: string | null = null) {
    const rows = await this
      .rows(sql`UPDATE billing.accounts SET customer=${customer},billing_email=coalesce(billing_email,${email})
      WHERE scope=${this.scope} AND org=${org} AND (customer IS NULL OR customer=${customer})
      RETURNING org`);
    if (!rows.length) {
      throw Error("Billing customer conflict");
    }
  }
  async receive(e: Event) {
    const customer = await this.checkouts.resolve(e);
    const result = await this.rows(sql`
      INSERT INTO billing.receipts(scope,event_id,customer,reported_customer,transaction_id,kind,target)
      VALUES(${this.scope},${e.id},${customer},${e.customer},${e.transactionId ?? null},${e.type},${e.change ? JSON.stringify(e.change) : null}::jsonb)
      ON CONFLICT (scope,event_id) DO UPDATE SET event_id=excluded.event_id
      WHERE billing.receipts.reported_customer=excluded.reported_customer
        AND billing.receipts.kind=excluded.kind
        AND billing.receipts.target IS NOT DISTINCT FROM excluded.target
        AND billing.receipts.transaction_id IS NOT DISTINCT FROM excluded.transaction_id
      RETURNING event_id`);
    if (!result.length) {
      throw Error("Conflicting payment event");
    }
    return (
      (
        await this.rows<{ org: string }>(sql`SELECT org FROM billing.accounts
      WHERE scope=${this.scope} AND customer=${customer}`)
      )[0]?.org ?? null
    );
  }
  async page(after: string, pendingOnly = false) {
    return this.rows<{ org: string }>(sql`SELECT org FROM billing.accounts WHERE scope=${this.scope}
      AND customer IS NOT NULL AND (NOT ${pendingOnly} OR pending IS NOT NULL) AND org>${after} ORDER BY org LIMIT 100`);
  }
  async details(org: string) {
    const account = await this.account(org);
    const [balance] = await this.rows<{ credits: string; mismatch: boolean }>(sql`
      SELECT coalesce(sum(delta),0)::text AS credits, EXISTS (
        SELECT 1 FROM billing.checkouts WHERE scope=${this.scope}
        AND customer=${account?.customer ?? null} AND mismatch
      ) AS mismatch
      FROM billing.credit_entries WHERE scope=${this.scope} AND org=${org}`);
    const purchases = await this.rows<{
      id: string;
      amount: string;
      currency: string;
      paidAt: string | null;
      refunded: string;
      lines: Purchase["lines"];
    }>(sql`
      SELECT p.purchase AS id,p.amount::text,p.currency,p.paid_at AS "paidAt",p.lines,
        coalesce(sum(r.amount),0)::text AS refunded
      FROM billing.purchases p LEFT JOIN billing.refunds r USING (scope,org,purchase)
      WHERE p.scope=${this.scope} AND p.org=${org}
      GROUP BY p.scope,p.purchase ORDER BY coalesce(p.paid_at,p.created_at) DESC,p.purchase LIMIT 50`);
    return {
      account,
      credits: balance?.credits ?? "0",
      purchases,
      checkoutMismatch: !!balance?.mismatch || !!account?.review.includes("customer-mismatch"),
    };
  }
  async syncBatch(customer: string) {
    const [account] = await this.rows<{ due: boolean }>(sql`SELECT audited_at IS NULL OR
      audited_at <= now() - interval '24 hours' AS due FROM billing.accounts
      WHERE scope=${this.scope} AND customer=${customer}`);
    const rows = await this.rows<{ id: string; target: Change | null }>(sql`
      SELECT event_id AS id,target FROM billing.receipts WHERE scope=${this.scope}
      AND customer=${customer} AND reconciled_at IS NULL ORDER BY received_at,event_id LIMIT 500`);
    return {
      events: rows.map((r) => r.id),
      full: !account || account.due || rows.some((r) => !r.target),
      changes: rows.flatMap((r) => (r.target ? [r.target] : [])),
    };
  }
  async record(
    c: Config,
    org: string,
    customer: string,
    events: string[],
    data: Snapshot,
    observed: Observation | null,
    full = true,
    readAt?: number,
  ) {
    const scope = this.scope;
    const [locked] = await this.rows<Account>(sql`SELECT * FROM billing.accounts WHERE
      scope=${scope} AND org=${org} AND customer=${customer} FOR UPDATE`);
    if (!locked) {
      throw Error("Missing billing account");
    }
    if (locked.pending && c.platform === "broker") {
      throw Error("Resolve prior billing command first");
    }
    const ownership = data.references ? await this.checkouts.verify(customer, data) : null;
    const verified = ownership?.snapshot ?? data;
    const now = Date.now();
    const change =
      locked.plan_change && settle(locked.plan_change, verified.subscriptions, now, readAt);
    const snapshot = {
      ...verified,
      subscriptions: keepPaidPlan(verified.subscriptions, change),
    };
    const context = ledgerContext(c, locked, observed);
    const ledger = new Ledger(this.db, scope);
    const replay =
      !full && context.digest !== locked.ledger_context
        ? await ledger.history(
            org,
            snapshot.purchases.map((p) => p.id),
          )
        : [];
    const result = reconcile(
      c,
      locked,
      observed,
      { ...snapshot, purchases: [...snapshot.purchases, ...replay] },
      context,
      !!ownership?.mismatch,
      now,
    );
    const { desired, revision, rejected, overdue, overdueSince } = result;
    let { decision } = result;
    // History may span many pages. Leave a hold in place if a newer receipt still needs a read.
    if (decision?.command.name === "iam.clearHold") {
      const newer = await this.rows(sql`SELECT 1 FROM billing.receipts
        WHERE scope=${scope} AND customer=${customer} AND reconciled_at IS NULL
          AND event_id NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(events)}::jsonb))
        LIMIT 1`);
      if (newer.length) {
        decision = null;
      }
    }
    // Detached accounting can advance while an earlier broker receipt remains unresolved.
    const pending = locked.pending ?? decision?.command;
    await ledger.post(org, snapshot.purchases, desired);
    await this.db.execute(sql`UPDATE billing.accounts SET revision=${revision},
      history=${JSON.stringify(context.history)}::jsonb,
      ledger_context=${context.digest},purchase_reviews=${JSON.stringify(desired.purchaseReviews)}::jsonb,
      audited_at=CASE WHEN ${full} THEN now() ELSE audited_at END,
      rejection=CASE WHEN ${!!rejected || !observed || !observed.active || !!desired.review.length} THEN rejection ELSE NULL END,
      synchronized=${!!observed?.synchronized && !pending && !desired.review.length},
      desired_profile=${desired.managed ? desired.profile : null},overdue=${overdue},
      overdue_since=${instantParam(overdueSince)},
      plan_change=${change ? JSON.stringify(change) : null}::jsonb,review=${JSON.stringify(desired.review)}::jsonb,
      subscriptions=${JSON.stringify(snapshot.subscriptions)}::jsonb,
      pending=${pending ? JSON.stringify(pending) : null}::jsonb,
      synced_at=now() WHERE scope=${scope} AND org=${org}`);
    // A webhook arriving during the provider read belongs to the next pass.
    if (events.length) {
      await this.db.execute(sql`UPDATE billing.receipts SET reconciled_at=now()
      WHERE scope=${scope} AND customer=${customer}
      AND event_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(events)}::jsonb))`);
    }
    return decision;
  }
  async confirm(org: string, commandKey: string, result: Receipt = { ok: true }) {
    const account = await this.account(org);
    const command = account?.pending;
    if (!command || command.input.commandKey !== commandKey) {
      throw Error("Stale billing command receipt");
    }
    let managed = account.managed;
    if (result.ok && command.name === "operations.applyEntitlements") {
      const edits = command.input.overrides ?? [];
      managed =
        edits.length && !command.replaceProfile
          ? [
              ...managed.filter(
                (old) => !edits.some((n) => n.key === old.key && n.projectId === old.projectId),
              ),
              ...edits,
            ]
          : edits;
    }
    const rejection = result.ok
      ? null
      : JSON.stringify({ fingerprint: fingerprint(command), error: result.error });
    const saved = await this.rows(sql`UPDATE billing.accounts SET pending=NULL,
      managed=${JSON.stringify(managed)}::jsonb, rejection=${rejection}::jsonb,
      review=review || ${JSON.stringify(result.ok ? [] : [result.error])}::jsonb
      WHERE scope=${this.scope} AND org=${org}
        AND pending->'input'->>'commandKey'=${commandKey} RETURNING org`);
    if (!saved.length) {
      throw Error("Stale billing command receipt");
    }
  }
}
