import { describe, expect, it, jest } from "@jest/globals";
import type { EventDeliveryAttemptResult } from "../EventDeliveryOutcome.js";
import { runDeliveryAttempts, type EventDeliveryPlan } from "../EventDeliveryWorkflow.js";
import type { EventReference } from "../EventSnapshot.js";

type Attempt = (refs: readonly EventReference[]) => Promise<EventDeliveryAttemptResult>;
type Retry = (
  refs: readonly EventReference[],
  attempt: number,
) => Promise<EventDeliveryAttemptResult>;

function plan(eventIds: string[], maxAttempts = 3): EventDeliveryPlan {
  return {
    kind: eventIds.length > 1 ? "batch" : "single",
    eventRefs: eventIds.map((eventId) => ({ eventId }) as EventReference),
    handler: {
      action: "search.documentUpdated",
      retryPolicy: { maxAttempts, intervalSeconds: 2, backoffRate: 3 },
    } as EventDeliveryPlan["handler"],
  };
}

const retryable = { success: false, error: { message: "busy", retryable: true } } as const;

function runner(first: Attempt, retry: Retry = jest.fn<Retry>()) {
  return {
    first: jest.fn(first),
    retry: jest.fn(retry),
    sleep: jest.fn<(ms: number) => Promise<void>>(async () => {}),
  };
}

describe("runDeliveryAttempts", () => {
  it("SC-q8h1 retries only transient failures in a mixed batch", async () => {
    const rejected = { eventId: "bad", code: "REJECTED", message: "rejected", retryable: false };
    const attempts = runner(
      async () => ({
        ...retryable,
        failedEventIds: ["bad", "busy"],
        failures: [rejected, { eventId: "busy", code: "BUSY", ...retryable.error }],
      }),
      async () => ({ success: true }),
    );
    const result = await runDeliveryAttempts(plan(["ok", "bad", "busy"]), attempts);
    expect(attempts.retry.mock.calls).toEqual([[[{ eventId: "busy" }], 2]]);
    expect(result.succeededEventIds).toEqual(["ok", "busy"]);
    expect(result.failures).toEqual([{ ...rejected, attempts: 1 }]);
  });
  it("SC-a3c5: a successful first attempt starts no child workflow", async () => {
    const attempts = runner(async () => ({ success: true }));

    await expect(runDeliveryAttempts(plan(["e1"]), attempts)).resolves.toEqual({
      succeededEventIds: ["e1"],
      failedEventIds: [],
      attempts: 1,
    });
    expect(attempts.first).toHaveBeenCalledTimes(1);
    expect(attempts.retry).not.toHaveBeenCalled();
    expect(attempts.sleep).not.toHaveBeenCalled();
  });

  it("SC-a4k6: a retry is a child attempt with its number and only the failed events", async () => {
    const attempts = runner(
      async () => ({ ...retryable, failedEventIds: ["e2"] }),
      async () => ({ success: true }),
    );

    await expect(runDeliveryAttempts(plan(["e1", "e2"]), attempts)).resolves.toEqual({
      succeededEventIds: ["e1", "e2"],
      failedEventIds: [],
      attempts: 2,
    });
    expect(attempts.first).toHaveBeenCalledTimes(1);
    expect(attempts.retry.mock.calls).toEqual([[[{ eventId: "e2" }], 2]]);
    expect(attempts.sleep.mock.calls).toEqual([[2000]]);
  });

  it("SC-m4s8 / SC-j8f4: retries follow the policy delays and stop at maxAttempts", async () => {
    const attempts = runner(
      async () => retryable,
      async () => retryable,
    );

    await expect(runDeliveryAttempts(plan(["e1"]), attempts)).resolves.toEqual({
      succeededEventIds: [],
      failedEventIds: ["e1"],
      attempts: 3,
      failures: [{ eventId: "e1", attempts: 3, ...retryable.error, code: "DELIVERY_FAILED" }],
      error: { ...retryable.error, code: "DELIVERY_FAILED" },
    });
    expect(attempts.retry.mock.calls.map(([, attempt]) => attempt)).toEqual([2, 3]);
    expect(attempts.sleep.mock.calls).toEqual([[2000], [6000]]);
  });

  it("SC-a6n2: a non-retryable first attempt ends the delivery without a retry", async () => {
    const error = { message: "rejected", code: "INVALID", retryable: false };
    const attempts = runner(async () => ({ success: false, error }));

    await expect(runDeliveryAttempts(plan(["e1"]), attempts)).resolves.toEqual({
      succeededEventIds: [],
      failedEventIds: ["e1"],
      attempts: 1,
      failures: [{ eventId: "e1", attempts: 1, ...error }],
      error,
    });
    expect(attempts.retry).not.toHaveBeenCalled();
    expect(attempts.sleep).not.toHaveBeenCalled();
  });
});
