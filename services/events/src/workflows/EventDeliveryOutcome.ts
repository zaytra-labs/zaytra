import type { EventBatchHandlerResponse, EventFailure } from "@zaytra/event-contracts";
import type { EventReference } from "./EventSnapshot.js";

export type EventDeliveryAttemptResult =
  | { readonly success: true }
  | {
      readonly success: false;
      readonly failedEventIds?: string[];
      readonly failures?: EventFailure[];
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
  if (response.outcomes) {
    const expected = new Set(refs.map((ref) => ref.eventId));
    const failures: EventFailure[] = [];
    for (const outcome of response.outcomes) {
      if (!expected.delete(outcome.eventId) || typeof outcome.success !== "boolean") {
        return malformed();
      }
      if (!outcome.success) {
        const { eventId, code, message, retryable } = outcome;
        if (!code || typeof message !== "string" || typeof retryable !== "boolean") {
          return malformed();
        }
        failures.push({ eventId, code, message, retryable });
      }
    }
    if (expected.size || !failures.length) {
      return malformed();
    }
    return {
      success: false,
      failures,
      failedEventIds: failures.map((f) => f.eventId),
      error: {
        code: "PARTIAL_DELIVERY",
        message: "Some events failed",
        retryable: failures.some((f) => f.retryable),
      },
    };
  }
  // BR-g5d1: duplicates and unknown identifiers are ignored. A list that names no event of this
  // batch fails the whole batch under the handler's own error policy.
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

function malformed(): EventDeliveryAttemptResult {
  return {
    success: false,
    error: {
      code: "INVALID_HANDLER_OUTCOME",
      message: "Incomplete delivery result",
      retryable: true,
    },
  };
}
