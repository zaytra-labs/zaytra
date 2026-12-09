import type { EventBatchHandlerResponse } from "@zaytra/event-contracts";
import type { EventReference } from "./EventSnapshot.js";

export type EventDeliveryAttemptResult =
  | { readonly success: true }
  | {
      readonly success: false;
      readonly failedEventIds?: string[];
      readonly error: {
        readonly message: string;
        readonly code?: string;
        readonly retryable: boolean;
      };
    };

/** Whitelist delivery fields so handler data never becomes a durable attempt output. */
export function toDeliveryOutcome(
  response: EventBatchHandlerResponse<unknown>,
  refs: readonly EventReference[],
): EventDeliveryAttemptResult {
  if (response.success) {
    return { success: true };
  }
  const reported = new Set(response.failedEventIds);
  return {
    success: false,
    ...(response.failedEventIds === undefined
      ? {}
      : {
          failedEventIds: refs.filter((ref) => reported.has(ref.eventId)).map((ref) => ref.eventId),
        }),
    error: {
      message: response.error.message,
      code: response.error.code,
      retryable: response.error.retryable,
    },
  };
}
