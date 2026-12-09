import type { TransactionScript } from "../kernel/types.js";
import type { SettlePageParams } from "../repositories/Repository.js";
import { toEventReference, type SelectedEventReference } from "../workflows/EventSnapshot.js";
import type { EventDeliveryResult } from "../workflows/EventDeliveryWorkflow.js";

/** Checkpointed result of the page accept step; references never include payloads. */
export type DispatchPageAcceptanceResult =
  | { kind: "blocked"; ownerPageId: string }
  | { kind: "windowFull" }
  | { kind: "empty" }
  | { kind: "claimed"; records: SelectedEventReference[] };

export const AcceptDispatchPageScript: TransactionScript<
  { organizationId: string; pageId: string },
  DispatchPageAcceptanceResult
> = async ({ organizationId, pageId }, { repository }) => {
  const acceptance = await repository.acceptDispatchPage(organizationId, pageId);
  if (acceptance.kind !== "claimed") {
    return acceptance;
  }
  if (acceptance.records.some((record) => record.organizationId !== organizationId)) {
    throw new Error("Accepted events do not belong to the dispatched organization");
  }
  return { kind: "claimed", records: acceptance.records.map(toEventReference) };
};

export const MarkPageDispatchingScript: TransactionScript<
  { pageId: string; delivered: string[]; unsubscribed: string[] },
  void
> = (input, { repository }) => repository.markPageDispatching(input);

export const SettlePageScript: TransactionScript<SettlePageParams, void> = (
  input,
  { repository },
) => repository.settlePage(input);

export const PageHoldsClaimedEventsScript: TransactionScript<
  { organizationId: string; pageId: string },
  boolean
> = ({ organizationId, pageId }, { repository }) =>
  repository.pageHoldsClaimedEvents(organizationId, pageId);

export const RecordDeliveryOutcomeScript: TransactionScript<
  { workflowId: string; organizationId: string; result: EventDeliveryResult },
  void
> = (input, { repository }) => repository.recordDeliveryOutcome(input);

/** Recorded outcomes by delivery workflow ID; a delivery without an entry has not recorded one. */
export const ReadDeliveryOutcomesScript: TransactionScript<
  readonly string[],
  Record<string, EventDeliveryResult>
> = async (workflowIds, { repository }) =>
  Object.fromEntries(await repository.readDeliveryOutcomes(workflowIds));
