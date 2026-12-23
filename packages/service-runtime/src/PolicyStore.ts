import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { LimitsService, Snapshot } from "@zaytra/service-config";

/** Bind to the owner's current Drizzle transaction. No broker calls under this lock. */
export class PolicyStore {
  private readonly table;
  constructor(
    private readonly tx: Pick<NodePgDatabase, "execute">,
    private readonly limits: LimitsService,
    schema = limits.service,
  ) {
    this.table = sql`${sql.identifier(schema)}.policy_snapshots`;
  }

  async lock(scope: Snapshot["scope"], target: string) {
    const [row] = (
      await this.tx.execute<{ snapshot: Snapshot }>(sql`
      select snapshot from ${this.table} where scope=${scope} and target=${target} for update`)
    ).rows;
    if (!row?.snapshot) {
      return undefined;
    }
    return this.limits.install(undefined, row.snapshot, scope, target);
  }

  async install(next: Snapshot, scope: Snapshot["scope"], target: string) {
    this.limits.install(undefined, next, scope, target);
    // Compare the same JSON representation in local and remote deployments.
    const normalized: Snapshot = JSON.parse(JSON.stringify(next));
    await this.tx.execute(sql`insert into ${this.table}(scope,target,snapshot)
      values(${scope},${target},${JSON.stringify(normalized)}::jsonb) on conflict do nothing`);
    const previous = await this.lock(scope, target);
    const installed = this.limits.install(previous, normalized, scope, target);
    if (installed !== previous) {
      await this.tx
        .execute(sql`update ${this.table} set snapshot=${JSON.stringify(installed)}::jsonb
        where scope=${scope} and target=${target}`);
    }
    return installed;
  }
}
