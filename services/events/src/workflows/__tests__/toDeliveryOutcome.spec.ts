import { describe, expect, it } from "@jest/globals";
import { toDeliveryOutcome } from "../EventDeliveryOutcome.js";
import { runDeliveryAttempts, type EventDeliveryPlan } from "../EventDeliveryWorkflow.js";
import type { EventReference } from "../EventSnapshot.js";

const refs = ["e1", "e2", "e3"].map((eventId) => ({ eventId }) as EventReference);
const error = { message: "rejected", code: "REJECTED", retryable: false };

describe("toDeliveryOutcome", () => {
  it("SC-c1v6: an empty or unknown failure list keeps the handler's own error policy", () => {
    for (const failedEventIds of [[], ["unknown"]]) {
      expect(toDeliveryOutcome({ success: false, error, failedEventIds }, refs)).toEqual({
        success: false,
        failedEventIds: [],
        error,
      });
    }
    expect(toDeliveryOutcome({ success: false, error }, refs)).toEqual({ success: false, error });
  });

  it("BR-g5d1: duplicates and unknown identifiers are ignored", () => {
    expect(
      toDeliveryOutcome({ success: false, error, failedEventIds: ["e2", "e2", "unknown"] }, refs),
    ).toEqual({ success: false, failedEventIds: ["e2"], error });
  });

  it("SC-c1v6: a permanent failure with an empty list fails the whole batch without a retry", async () => {
    const plan = {
      kind: "batch",
      eventRefs: refs,
      handler: {
        action: "search.documentUpdated",
        retryPolicy: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 },
      },
    } as EventDeliveryPlan;
    let calls = 0;
    const result = await runDeliveryAttempts(plan, {
      first: async (pending) => {
        calls++;
        return toDeliveryOutcome({ success: false, error, failedEventIds: [] }, pending);
      },
      retry: async () => {
        throw new Error("Unexpected retry");
      },
      sleep: async () => {},
    });
    expect(calls).toBe(1);
    expect(result.succeededEventIds).toEqual([]);
    expect(result.failedEventIds).toEqual(["e1", "e2", "e3"]);
    expect(result.error).toEqual(error);
  });
});
