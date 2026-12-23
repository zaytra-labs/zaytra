import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Attempt } from "../providers/contract.js";
import type { Event, Snapshot } from "../domain.js";
import { reconcileOwnership, type Checkout } from "../ownership.js";

export class Checkouts {
  constructor(
    private db: Pick<NodePgDatabase, "execute">,
    private scope: string,
  ) {}
  private async rows<T>(statement: SQL): Promise<T[]> {
    return (await this.db.execute(statement)).rows as T[];
  }
  async matches(customer: string, id: string, checkoutKey?: string) {
    const [match] = await this.rows<{
      ok: boolean;
    }>(sql`SELECT bool_and(customer=${customer} AND NOT mismatch) AS ok
      FROM billing.checkouts WHERE scope=${this.scope}
      AND (transaction_id=${id} OR checkout_key=${checkoutKey ?? null})`);
    return match?.ok ?? !checkoutKey;
  }
  // Claim on each actual external attempt. A replay after an uncertain result must see
  // the existing row even when the SDK step never produced a durable checkpoint.
  async claim(org: string, customer: string, checkoutKey: string, price: string): Promise<Attempt> {
    const inserted = await this
      .rows(sql`INSERT INTO billing.checkouts(scope,checkout_key,customer,price)
      SELECT scope,${checkoutKey},customer,${price} FROM billing.accounts
      WHERE scope=${this.scope} AND org=${org} AND customer=${customer}
      ON CONFLICT (scope,checkout_key) DO NOTHING RETURNING checkout_key`);
    if (inserted.length) {
      return { kind: "new" };
    }
    const [existing] = await this.rows<{ id: string | null }>(sql`SELECT transaction_id AS id
      FROM billing.checkouts JOIN billing.accounts USING(scope,customer)
      WHERE scope=${this.scope} AND org=${org} AND customer=${customer} AND price=${price}
        AND checkout_key=${checkoutKey} AND NOT closed AND NOT mismatch`);
    if (!existing) {
      throw Error("Invalid checkout attempt");
    }
    return existing.id ? { kind: "linked", id: existing.id } : { kind: "recover" };
  }
  async link(org: string, customer: string, checkoutKey: string, transactionId: string) {
    const linked = await this.rows(sql`UPDATE billing.checkouts SET transaction_id=${transactionId}
      WHERE scope=${this.scope} AND customer=${customer} AND checkout_key=${checkoutKey}
        AND (transaction_id IS NULL OR transaction_id=${transactionId}) AND NOT mismatch
        AND EXISTS(SELECT 1 FROM billing.accounts WHERE scope=${this.scope} AND org=${org}
          AND customer=${customer}) RETURNING transaction_id`);
    if (!linked.length) {
      throw Error("Checkout does not match the billing account");
    }
  }
  async open(customer: string) {
    const rows = await this.rows<{ id: string }>(sql`SELECT transaction_id AS id
      FROM billing.checkouts WHERE scope=${this.scope} AND customer=${customer}
      AND transaction_id IS NOT NULL AND NOT closed AND NOT mismatch ORDER BY transaction_id`);
    return rows.map(({ id }) => id);
  }
  async resolve(e: Event) {
    let customer = e.customer;
    if (e.transactionId || e.checkoutKey) {
      const [binding] = await this.rows<{ customer: string; id: string }>(sql`
        SELECT customer,checkout_key AS id FROM billing.checkouts
        WHERE scope=${this.scope}
          AND (transaction_id=${e.transactionId ?? null} OR checkout_key=${e.checkoutKey ?? null})
        ORDER BY (transaction_id=${e.transactionId ?? null}) DESC NULLS LAST LIMIT 1`);
      if (binding && binding.customer !== e.customer) {
        customer = binding.customer;
        await this.db.execute(sql`UPDATE billing.checkouts SET mismatch=true
          WHERE scope=${this.scope} AND checkout_key=${binding.id}`);
      }
    }
    return customer;
  }
  async verify(customer: string, data: Snapshot) {
    const refs = data.references ?? [];
    const ids = refs.flatMap((r) => (r.transactionId ? [r.transactionId] : []));
    const keys = refs.flatMap((r) => (r.checkoutKey ? [r.checkoutKey] : []));
    const links = await this.rows<Checkout>(sql`
      SELECT transaction_id AS id,checkout_key AS key,customer,closed,mismatch
      FROM billing.checkouts WHERE scope=${this.scope} AND (
        (customer=${customer} AND mismatch)
        OR transaction_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
        OR checkout_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb))
      )`);
    const result = reconcileOwnership(customer, data, links);
    if (result.closed.length) {
      await this.db.execute(sql`UPDATE billing.checkouts SET closed=true
        WHERE scope=${this.scope} AND transaction_id IN
        (SELECT jsonb_array_elements_text(${JSON.stringify(result.closed)}::jsonb))`);
    }
    if (result.conflicts.length) {
      await this.db.execute(sql`UPDATE billing.checkouts SET mismatch=true
        WHERE scope=${this.scope} AND transaction_id IN
        (SELECT jsonb_array_elements_text(${JSON.stringify(result.conflicts)}::jsonb))`);
    }
    return result;
  }
}
