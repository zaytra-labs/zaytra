import { PolicyStore, type LimitsService } from "zaytra/limits";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type ExportRequest = { organizationId: string; actor: string; commandKey: string };

export async function createExport(
  db: NodePgDatabase,
  limits: LimitsService,
  { organizationId, actor, commandKey }: ExportRequest,
) {
  const snapshot = await new PolicyStore(db, limits).lock("organization", organizationId);
  const [existing] = (
    await db.execute<{ csv: string }>(sql`select csv from reports.export
      where organization_id=${organizationId} and actor=${actor} and command_key=${commandKey}`)
  ).rows;
  if (existing) return existing.csv;
  const failure = limits.gate(snapshot, "reports.exports");
  if (failure) throw Error(failure);
  const [report] = (
    await db.execute<{ csv: string }>(sql`insert into reports.export
      (organization_id,actor,command_key,csv)
      select ${organizationId},${actor},${commandKey},'organization,previous_exports' || chr(10) ||
        ${organizationId}::text || ',' || count(*)::text from reports.export where organization_id=${organizationId}
      returning csv`)
  ).rows;
  return report!.csv;
}
