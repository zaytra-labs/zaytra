import { type EventScope } from "@zaytra/event-contracts";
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
  { scope: EventScope; pageId: string },
  DispatchPageAcceptanceResult
> = async ({ scope, pageId }, { repository }) => {
  const acceptance = await repository.acceptDispatchPage(scope, pageId);
  if (acceptance.kind !== "claimed") {
    return acceptance;
  }
  if (
    acceptance.records.some(
      (record) => record.scopeType !== scope.scopeType || record.scopeId !== scope.scopeId,
    )
  ) {
    throw new Error("Accepted events do not belong to the dispatched scope");
  }
  return { kind: "claimed", records: acceptance.records.map(toEventReference) };
};

export const MarkPageDispatchingScript: TransactionScript<
  { scope: EventScope; pageId: string; delivered: string[]; unsubscribed: string[] },
  void
> = (input, { repository }) => repository.markPageDispatching(input);

export const SettlePageScript: TransactionScript<SettlePageParams, void> = (
  input,
  { repository },
) => repository.settlePage(input);

export const PageHoldsClaimedEventsScript: TransactionScript<
  { scope: EventScope; pageId: string },
  boolean
> = ({ scope, pageId }, { repository }) => repository.pageHoldsClaimedEvents(scope, pageId);

export const HasClaimableEventsScript: TransactionScript<{ scope: EventScope }, boolean> = (
  { scope },
  { repository },
) => repository.hasClaimableEvents(scope);

export const RecordDeliveryOutcomeScript: TransactionScript<
  { workflowId: string; scope: EventScope; result: EventDeliveryResult },
  void
> = (input, { repository }) => repository.recordDeliveryOutcome(input);

/** Recorded outcomes by delivery workflow ID; a delivery without an entry has not recorded one. */
export const ReadDeliveryOutcomesScript: TransactionScript<
  { scope: EventScope; workflowIds: readonly string[] },
  Record<string, EventDeliveryResult>
> = async ({ scope, workflowIds }, { repository }) =>
  Object.fromEntries(await repository.readDeliveryOutcomes(scope, workflowIds));
