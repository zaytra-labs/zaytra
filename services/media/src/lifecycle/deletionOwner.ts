import { DBOS } from "@zaytra/service-runtime";

/** Query the owning DBOS database. A successful miss after retention is
 * distinct from a failed lookup. Cancelled and exhausted runs may resume. */
export async function deletionOwnerInactive(workflowId: string): Promise<boolean> {
  const owner = await DBOS.getWorkflowStatus(workflowId);
  return owner === null || owner.status === "SUCCESS" || owner.status === "ERROR";
}
