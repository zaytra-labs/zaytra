import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import { iamGauges } from "../../gauges.js";

export async function seedOrganizationPolicy(
  db: Database,
  target: string,
  limits: Record<string, number> = {},
) {
  const values = Object.fromEntries(
    iamGauges
      .filter((g) => g.scope === "organization")
      .map((g) => [
        g.key,
        limits[g.key] === undefined
          ? g.default
          : { kind: "GAUGE", unit: "count", mode: "HARD", value: limits[g.key] },
      ]),
  );
  const snapshot = { scope: "organization", target, service: "iam", revision: 1, limits: values };
  await db.execute(sql`insert into iam.policy_snapshots values('organization',${target},${JSON.stringify(snapshot)})
    on conflict(scope,target) do update set snapshot=excluded.snapshot`);
}
