import { createHash } from "node:crypto";
import { type EventScope } from "@zaytra/event-contracts";

/** Largest group of events one page accepts and one batch handler call receives. */
export const DISPATCH_PAGE_SIZE = 500;
/** Per-scope limit of events in `claimed + dispatching`, checked on every page accept. */
export const DISPATCH_WINDOW = 8000;
/** Accumulation window between a publication and the coordinator it enqueues. */
export const DISPATCH_ACCUMULATION_DELAY_SECONDS = 1;
/** How long a coordinator waits for a page before releasing its `event_dispatch` slot. */
export const DISPATCH_PAGE_WAIT_SECONDS = 60;
/**
 * Bounded waits of `settlePage` for one delivery: the first wait is short, each next one is twice
 * as long up to the maximum. The outcome is read from `event_delivery_outcomes` after every wait,
 * so a delivery whose DBOS record is already gone costs at most one wait.
 */
export const DELIVERY_OUTCOME_WAIT_MIN_SECONDS = 1;
export const DELIVERY_OUTCOME_WAIT_MAX_SECONDS = 60;
/**
 * One wait of `dispatchFollowUp` for the end of its coordinator, which normally ends within a
 * second. The status is read again after every wait.
 */
export const DISPATCH_FOLLOW_UP_WAIT_SECONDS = 5;
/** DBOS statuses of a workflow that still runs; any other status or no record means it does not. */
export const RUNNING_WORKFLOW_STATUSES: ReadonlySet<string> = new Set([
  "PENDING",
  "ENQUEUED",
  "DELAYED",
]);
/** Pages per coordinator run; bounds the coordinator workflow history. */
export const DISPATCH_MAX_PAGES = 100;
/** Independent ordering keys whose deliveries are enqueued concurrently. */
export const DELIVERY_START_CONCURRENCY = 16;
/** Durable pause bounds between retries of a dispatch mechanism step. */
export const MECHANISM_RETRY_MIN_DELAY_MS = 25;
export const MECHANISM_RETRY_MAX_DELAY_MS = 30_000;
/** Alert thresholds for the dispatch health snapshot. */
export const CLAIMED_STALE_AFTER_MS = 5 * 60_000;
export const DISPATCHING_STALE_AFTER_MS = 15 * 60_000;

export const BATCH_EVENT_ACTION_SUFFIX = ":batch";

/** Deduplication ID: at most one enqueued or running coordinator per scope. */
export function dispatchCoordinatorDeduplicationId(scope: EventScope): string {
  return `events:dispatch:${scope.scopeType}:${scope.scopeId}`;
}

export function dispatchPageWorkflowId(coordinatorWorkflowId: string, page: number): string {
  return `${coordinatorWorkflowId}:page:${page}`;
}

export function dispatchFollowUpWorkflowId(coordinatorWorkflowId: string): string {
  return `${coordinatorWorkflowId}:follow-up`;
}

/** Hashed, so the ID keeps its length in a scope whose coordinators follow each other for long. */
export function nextDispatchCoordinatorId(
  scope: EventScope,
  coordinatorWorkflowId: string,
): string {
  const digest = createHash("sha256").update(coordinatorWorkflowId).digest("hex").slice(0, 32);
  return `events:dispatch:${scope.scopeType}:${scope.scopeId}:after:${digest}`;
}

export function settlePageWorkflowId(pageWorkflowId: string): string {
  return `${pageWorkflowId}:settle`;
}
