import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { instant } from "../decisions.js";
import type { Charge, Command, Customer, Subscription, Target } from "../contracts.js";

export type Purpose = "checkout" | "portal" | "payment";
export type Session = Target & {
  token: string;
  customerId: string;
  owner: string;
  purpose: Purpose;
  chargeIds: string[];
  completed: boolean;
};

const id = z.string().regex(/^[A-Za-z0-9._-]{1,128}$/);
export const providerEvent = z.strictObject({
  id,
  organizationId: z.uuid(),
  subscriptionId: id,
  chargeId: id,
  price: id,
  amountMinor: z.number().int().min(1).max(100_000_000),
  chargedAt: z.iso.datetime({ offset: true }),
  through: z.iso.datetime({ offset: true }),
  status: z.enum(["due", "paid"]),
}).refine((event) => Number.isFinite(Date.parse(event.through)) &&
  Number.isFinite(Date.parse(event.chargedAt)) && instant(event.through) > instant(event.chargedAt));

type CommandReply = { customerId: string; adjustment?: string };
type Database = Pick<NodePgDatabase, "execute">;

/**
 * Test double for an independently durable provider. No platform service queries these tables.
 * Each method has its own transaction so a lost provider reply is a real recovery boundary.
 */
export class MockProvider {
  constructor(
    private readonly db: NodePgDatabase,
    readonly origin: string,
  ) {}

  async current({ instance, org }: Target): Promise<Customer | undefined> {
    return this.db.transaction(async (db) => {
      const [row] = (
        await db.execute<Omit<Customer, "subscriptions" | "charges">>(
          sql`select id,state,owner_id as "ownerId",email from billing.mock_customer
          where instance=${instance} and org=${org} for share`,
        )
      ).rows;
      if (!row) return;
      const subscriptions = (
        await db.execute<Subscription>(sql`select id,price,monthly_minor as "monthlyMinor",active
        from billing.mock_subscription where customer_id=${row.id} order by id`)
      ).rows;
      const charges = (
        await db.execute<Charge>(sql`select id,price,subscription_id as "subscriptionId",
        to_char(charged_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "chargedAt",
        to_char(through_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as through,
        amount_minor as "amountMinor",status from billing.mock_charge where customer_id=${row.id}
        order by charged_at,id`)
      ).rows;
      return { ...row, subscriptions, charges };
    });
  }

  async apply(command: Command) {
    const { action, instance, org, commandKey } = command;
    return this.db.transaction(async (db) => {
      const body = JSON.stringify(command);
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${"mock/" + commandKey},0))`,
      );
      const [receipt] = (
        await db.execute<{ same: boolean; result: CommandReply }>(sql`select
        payload=${body}::jsonb as same, result from billing.mock_receipt where command_key=${commandKey}`)
      ).rows;
      if (receipt) {
        if (!receipt.same) throw Error("IDEMPOTENCY_CONFLICT");
        return receipt.result;
      }
      if (action.kind === "customer") {
        await db.execute(sql`insert into billing.mock_customer(instance,org,creation_key,owner_id,email)
          values(${instance},${org},${action.creationKey},${action.owner},${action.email})
          on conflict (creation_key) do update set owner_id=excluded.owner_id,email=excluded.email
          where billing.mock_customer.instance=excluded.instance and billing.mock_customer.org=excluded.org
            and billing.mock_customer.state<>'archived'`);
      }
      const [row] = (
        await db.execute<{ id: string }>(sql`select id from billing.mock_customer
        where instance=${instance} and org=${org} for update`)
      ).rows;
      if (!row) throw Error("Unknown customer");
      const result: CommandReply = { customerId: row.id };
      if (action.kind === "adjust") {
        const [charge] = (
          await db.execute<{ status: string }>(sql`update billing.mock_charge set status=
          case status when 'paid' then 'refunded' when 'due' then 'credited' else status end
          where customer_id=${row.id} and id=${action.chargeId} returning status`)
        ).rows;
        if (!charge) throw Error("Unknown provider charge");
        await db.execute(sql`insert into billing.mock_adjustment(customer_id,charge_id,outcome)
          values(${row.id},${action.chargeId},${charge.status}) on conflict do nothing`);
        result.adjustment = charge.status;
      } else if (action.kind === "status") {
        await db.execute(sql`update billing.mock_customer set state=${action.status}
          where id=${row.id} and state<>'archived'`);
      } else if (action.kind !== "customer") throw Error("Unknown provider command");
      await db.execute(sql`insert into billing.mock_receipt(command_key,payload,result)
        values(${commandKey},${body}::jsonb,${JSON.stringify(result)}::jsonb)`);
      return result;
    });
  }

  /** Simulate the external ledger commit before delivering a webhook. A late 'due' cannot undo payment. */
  async record(instance: string, event: z.output<typeof providerEvent>) {
    return this.db.transaction(async (db) => {
      const inserted = await db.execute(sql`insert into billing.mock_webhook values
        (${instance},${event.organizationId},${event.id},${JSON.stringify(event)}::jsonb) on conflict do nothing returning event_id`);
      if (!inserted.rows.length) {
        const prior =
          await db.execute(sql`select 1 from billing.mock_webhook where instance=${instance}
          and org=${event.organizationId} and event_id=${event.id}
          and payload=${JSON.stringify(event)}::jsonb`);
        if (!prior.rows.length) throw Error("Conflicting provider event");
        return;
      }
      const [row] = (
        await db.execute<{ id: string }>(sql`select id from billing.mock_customer
        where instance=${instance} and org=${event.organizationId} for update`)
      ).rows;
      if (!row) throw Error("Unknown customer");
      await db.execute(sql`insert into billing.mock_subscription(customer_id,id,price,monthly_minor)
        values(${row.id},${event.subscriptionId},${event.price},${event.amountMinor}) on conflict do nothing`);
      const result = await db.execute(sql`insert into billing.mock_charge as c
        (id,customer_id,subscription_id,price,charged_at,through_at,amount_minor,status)
        values(${event.chargeId},${row.id},${event.subscriptionId},${event.price},${event.chargedAt},${event.through},
          ${event.amountMinor},${event.status})
        on conflict(customer_id,id) do update set status=case when c.status='due' then excluded.status else c.status end
        where c.customer_id=excluded.customer_id and c.subscription_id=excluded.subscription_id
          and c.charged_at=excluded.charged_at and c.through_at=excluded.through_at
          and c.amount_minor=excluded.amount_minor and c.price=excluded.price returning id`);
      if (!result.rows.length) throw Error("Conflicting provider charge");
      // Derive recurring terms by period, independently of webhook arrival order.
      await db.execute(sql`update billing.mock_subscription s
        set price=latest.price, monthly_minor=latest.amount_minor
        from (select price,amount_minor from billing.mock_charge
          where customer_id=${row.id} and subscription_id=${event.subscriptionId}
          order by charged_at desc,id desc limit 1) latest
        where s.customer_id=${row.id} and s.id=${event.subscriptionId}`);
    });
  }

  async issue(
    { instance, org }: Target,
    owner: string,
    purpose: Purpose,
    key: string,
    chargeIds: string[] = [],
  ) {
    const authorized = JSON.stringify([...new Set(chargeIds)].sort());
    if (purpose === "payment" ? !chargeIds.length : chargeIds.length !== 0)
      throw Error("Session unavailable");
    const [row] = (
      await this.db.execute<{ token: string }>(sql`insert into billing.mock_session as s
      (customer_id,owner_id,purpose,command_key,charge_ids,expires_at)
      select c.id,${owner},${purpose},${key},
        ${authorized}::jsonb,clock_timestamp()+interval '10 minutes'
      from billing.mock_customer c where instance=${instance} and org=${org} and owner_id=${owner}
        and state='active' and (${purpose}<>'payment' or
          (select jsonb_agg(i.id order by i.id collate "C") from billing.mock_charge i
            where i.customer_id=c.id and status='due')=${authorized}::jsonb)
      on conflict(customer_id,owner_id,purpose,command_key) do update set command_key=s.command_key
        where s.expires_at>clock_timestamp() and s.completed_at is null and s.charge_ids=excluded.charge_ids returning token`)
    ).rows;
    if (!row) throw Error("Session unavailable");
    return { purpose, url: new URL("/mock/session/" + row.token, this.origin).href };
  }

  async session(token: string, db: Database = this.db, lock = false) {
    const [session] = (
      await db.execute<Session>(sql`select token,c.instance,c.org,s.owner_id as owner,
      s.customer_id as "customerId",s.purpose,s.charge_ids as "chargeIds",s.completed_at is not null as completed
      from billing.mock_session s join billing.mock_customer c on c.id=s.customer_id
      where token=${token} and s.expires_at>clock_timestamp() and s.owner_id=c.owner_id and c.state='active'
      ${lock ? sql`for update of c,s` : sql.empty()}`)
    ).rows;
    if (!session) throw Error("Session unavailable");
    return session;
  }

  async redeem(token: string) {
    return this.db.transaction(async (db) => {
      const session = await this.session(token, db, true);
      if (session.completed) return session;
      const { purpose, customerId, chargeIds } = session;
      if (purpose === "payment") {
        // Only the invoices named when the payment-only session opened.
        await db.execute(sql`update billing.mock_charge set status='paid'
          where customer_id=${customerId} and status='due'
            and id in (select jsonb_array_elements_text(${JSON.stringify(chargeIds)}::jsonb))`);
      } else if (purpose === "checkout") {
        await db.execute(sql`insert into billing.mock_subscription(customer_id,id,price,monthly_minor)
          values(${customerId},${token},'pro-monthly',2900)`);
        await db.execute(sql`insert into billing.mock_charge values
          (${token},${customerId},${token},'pro-monthly',now(),now()+interval '1 month',2900,'paid')`);
      } else {
        await db.execute(
          sql`update billing.mock_subscription set active=false where customer_id=${customerId}`,
        );
      }
      await db.execute(
        sql`update billing.mock_session set completed_at=clock_timestamp() where token=${token}`,
      );
      return session;
    });
  }
}
