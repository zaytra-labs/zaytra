import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { hashContent } from "zaytra/runtime";
import { ServiceRepository } from "zaytra/service";
import type {
  Account,
  Action,
  Command,
  History,
  Notice,
  Receipt,
  Summary,
  Target,
} from "../contracts.js";

export class LedgerRepository extends ServiceRepository {
  private get tx(): NodePgDatabase {
    return this.connection;
  }

  async cursor(instance: string) {
    const [row] = (
      await this.tx.execute<{ cursor: string | null }>(sql`select cursor from billing.scan
      where instance=${instance}`)
    ).rows;
    return row?.cursor ?? null;
  }

  async advance(instance: string, cursor: string | null) {
    await this.tx.execute(sql`insert into billing.scan(instance,cursor,completed_at) values
      (${instance}, ${cursor}, case when ${cursor}::uuid is null then clock_timestamp() end)
      on conflict (instance) do update set cursor=excluded.cursor,completed_at=excluded.completed_at`);
  }

  async unfinished(instance: string, after: string | null) {
    const rows = await this.tx.execute<{ org: string }>(sql`select org from (
      select org from billing.notice where instance=${instance} and processed_at is null
      union select org from billing.command where instance=${instance} and receipt is null
    ) pending where (${after}::uuid is null or org>${after}::uuid) order by org limit 50`);
    return rows.rows.map((row) => row.org);
  }

  async receive(notices: Notice[]) {
    const pending: Notice[] = [];
    for (const notice of notices) {
      const { instance, org, source, id } = notice;
      const encoded = JSON.stringify(notice);
      const result = await this.tx
        .execute(sql`insert into billing.notice(instance,source,event_id,org,body)
        values(${instance},${source},${id},${org},${encoded}::jsonb)
        on conflict(instance,source,event_id) do update set body=excluded.body
        where billing.notice.body=excluded.body returning processed_at`);
      if (!result.rows.length) throw Error("Conflicting event identity");
      if (result.rows[0]!.processed_at == null) pending.push(notice);
    }
    return pending;
  }

  async pending({ org, instance }: Target) {
    return (
      (
        await this.tx.execute<{ value: Command }>(sql`select payload as value from billing.command
      where instance=${instance} and org=${org} and receipt is null`)
      ).rows[0]?.value ?? null
    );
  }

  async load(target: Target) {
    const { instance, org } = target;
    // The creation identity exists before the first provider call and survives an uncertain create.
    const creationKey = hashContent(["mock", instance, org]);
    await this.tx.execute(sql`insert into billing.account(instance,org,creation_key)
      values(${instance},${org},${creationKey}) on conflict(instance,org) do nothing`);
    const [account] = await this.accounts(instance, org);
    const notices = (
      await this.tx.execute<{ body: Notice }>(sql`select body from billing.notice
      where instance=${instance} and org=${org} and processed_at is null order by received_at,source,event_id`)
    ).rows.map((row) => row.body);
    return { account: account!, notices };
  }

  async accounts(instance: string, org?: string) {
    return (
      await this.tx.execute<Account>(sql`select instance,org,creation_key as "creationKey",
      customer_id as "customerId",owner_id as "ownerId",history,summary from billing.account
      where instance=${instance} ${org ? sql`and org=${org}` : sql.empty()} order by org`)
    ).rows;
  }

  async page(instance: string, cursor: string | null) {
    return (
      await this.tx.execute<{ org: string }>(sql`select org from billing.account
      where instance=${instance} and ( ${cursor}::uuid is null or org>${cursor}::uuid )
      order by org limit 21`)
    ).rows;
  }

  async dashboard(instance: string) {
    const [row] = (
      await this.tx.execute<{
        monthlyMinor: string;
        overdueMinor: string;
        accounts: number;
        attention: number;
      }>(sql`select coalesce(sum((summary->>'monthlyMinor')::bigint),0)::text as "monthlyMinor",
        coalesce(sum((summary->>'balanceMinor')::bigint),0)::text as "overdueMinor",
        count(*)::int as accounts,
        count(*) filter(where summary is null or summary->>'synchronized'<>'true'
          or jsonb_array_length(summary->'review')>0
          or exists(select from billing.notice n where n.instance=a.instance and n.org=a.org
            and processed_at is null)
          or exists(select from billing.command c where c.instance=a.instance and c.org=a.org
            and receipt is null))::int as attention
      from billing.account a where instance=${instance}`)
    ).rows;
    return row!;
  }

  async resolve(target: Target, action: Action, commandKey: string): Promise<Command> {
    const { instance, org } = target;
    const command = { instance, org, commandKey, action };
    await this.tx.execute(sql`insert into billing.command(instance,org,command_key,payload)
      values(${instance},${org},${commandKey},${JSON.stringify(command)}::jsonb)`);
    return command;
  }

  async settle({ instance, org, commandKey }: Command, receipt: Receipt) {
    await this.tx.execute(sql`update billing.command
      set receipt=${JSON.stringify(receipt)}::jsonb, settled_at=clock_timestamp()
      where instance=${instance} and org=${org} and command_key=${commandKey} and receipt is null`);
  }

  async complete(
    account: Account,
    history: History,
    notices: Notice[],
    customerId: string | null,
    ownerId: string | null,
    summary: Summary,
  ) {
    const { instance, org } = account;
    await this.tx
      .execute(sql`update billing.account set owner_id=${ownerId},customer_id=${customerId},
      history=${JSON.stringify(history)}::jsonb, summary=${JSON.stringify(summary)}::jsonb,
      updated_at=clock_timestamp() where instance=${instance} and org=${org}`);
    // Newer events may already be durable. Acknowledge only the exact input set of this decision.
    if (notices.length) {
      const identifiers = notices.map(({ source, id }) => ({ source, id }));
      await this.tx.execute(sql`update billing.notice n set processed_at=clock_timestamp()
        from jsonb_to_recordset(${JSON.stringify(identifiers)}::jsonb) s(source text,id text)
        where n.instance=${instance} and n.org=${org} and n.source=s.source and n.event_id=s.id`);
    }
  }
}
