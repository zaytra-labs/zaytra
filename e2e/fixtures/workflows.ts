import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { query, workflowHistory } from "./database.js";
import { expect, recordWorkflowExecution } from "./testing.js";

const UUID = /^[0-9a-f-]{36}$/;

/** What DBOS knows a run by: its organization, or the user who started a run of the installation. */
function runOwner(owner: { readonly organizationId: string } | { readonly userId: string }) {
  if ("userId" in owner) {
    return ["zaytraSubject", decodeGlobalIdByType(owner.userId, GlobalIdEntity.User)];
  }
  const { organizationId } = owner;
  return [
    "zaytraOrganizationId",
    UUID.test(organizationId)
      ? organizationId
      : decodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
  ];
}

/**
 * Wait until every named workflow of one owner has finished successfully, and record the runs as
 * coverage evidence of the current test.
 */
export async function finishedWorkflows(
  database: string,
  owner: Parameters<typeof runOwner>[0],
  ...workflows: readonly string[]
) {
  const finished = async () => {
    const rows = await query(
      database,
      `SELECT DISTINCT w.attributes->>'zaytraOperation' AS workflow FROM ${workflowHistory} w
       WHERE w.status='SUCCESS' AND w.attributes->>$1=$2
         AND w.attributes->>'zaytraOperation'=ANY($3)`,
      [...runOwner(owner), workflows],
    );
    return rows.map((row) => row.workflow as string).toSorted();
  };
  await expect.poll(finished, { timeout: 20_000 }).toEqual([...workflows].toSorted());
  for (const workflow of workflows) {
    recordWorkflowExecution({ workflow, ok: true });
  }
}
