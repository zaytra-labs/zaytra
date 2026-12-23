import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Purchase, evaluate } from "../domain.js";

export class Ledger {
  constructor(
    private db: Pick<NodePgDatabase, "execute">,
    private scope: string,
  ) {}
  private async rows(statement: SQL) {
    return (await this.db.execute(statement)).rows;
  }

  // Only replay local evidence when the catalog or lifecycle changes.
  async history(org: string, except: string[]) {
    const result = await this.rows(sql`SELECT p.purchase AS id,p.amount::text,p.currency,
     to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
     to_char(p.paid_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "paidAt",p.lines,
     coalesce(jsonb_agg(jsonb_build_object('id',r.refund,'amount',r.amount::text))
       FILTER(WHERE r.refund IS NOT NULL),'[]') AS refunds
     FROM billing.purchases p LEFT JOIN billing.refunds r USING(scope,org,purchase)
     WHERE p.scope=${this.scope} AND p.org=${org} AND p.purchase NOT IN
       (SELECT jsonb_array_elements_text(${JSON.stringify(except)}::jsonb))
     GROUP BY p.scope,p.purchase`);
    return result as unknown as Purchase[];
  }
  async post(org: string, purchases: Purchase[], desired: ReturnType<typeof evaluate>) {
    const scope = this.scope;
    for (const p of purchases) {
      const match = await this.rows(sql`INSERT INTO billing.purchases
        (scope,org,purchase,amount,currency,created_at,paid_at,lines)
        VALUES (${scope},${org},${p.id},${p.amount},${p.currency},${p.createdAt},${p.paidAt},
          ${JSON.stringify(p.lines)}::jsonb)
        ON CONFLICT (scope,purchase) DO UPDATE
          SET paid_at=coalesce(excluded.paid_at,billing.purchases.paid_at)
        WHERE billing.purchases.org=excluded.org AND billing.purchases.amount=excluded.amount
          AND billing.purchases.currency=excluded.currency RETURNING purchase`);
      if (!match.length) {
        throw Error("Inconsistent purchase");
      }
      for (const r of p.refunds) {
        const accepted = await this
          .rows(sql`INSERT INTO billing.refunds(scope,org,purchase,refund,amount)
          VALUES(${scope},${org},${p.id},${r.id},${r.amount})
          ON CONFLICT (scope,refund) DO UPDATE SET refund=excluded.refund
          WHERE billing.refunds.purchase=excluded.purchase AND billing.refunds.amount=excluded.amount
          RETURNING refund`);
        if (!accepted.length) {
          throw Error("Inconsistent refund");
        }
      }
    }
    for (const effect of desired.grants) {
      await this.db
        .execute(sql`INSERT INTO billing.credit_entries(scope,org,purchase,line,kind,delta)
        VALUES(${scope},${org},${effect.purchase},${effect.line},'grant',${effect.credits})
        ON CONFLICT DO NOTHING`);
    }
    // A refund applies to every original grant, even when its price has left the catalog.
    for (const purchase of desired.fullRefunds) {
      await this.db
        .execute(sql`INSERT INTO billing.credit_entries(scope,org,purchase,line,kind,delta)
        SELECT scope,org,purchase,line,'reversal',-delta FROM billing.credit_entries
        WHERE scope=${scope} AND org=${org} AND purchase=${purchase} AND kind='grant'
        ON CONFLICT DO NOTHING`);
    }
  }
}
