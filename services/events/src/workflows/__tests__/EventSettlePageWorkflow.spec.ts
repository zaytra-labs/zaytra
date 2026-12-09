import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { DBOS } from "@zaytra/service-runtime";
import type { EventDeliveryResult } from "../EventDeliveryWorkflow.js";
import { awaitDeliveryOutcome } from "../EventSettlePageWorkflow.js";
import { retryMechanismStep } from "../EventMechanismRetry.js";

type Status = "ERROR" | "CANCELLED" | "MAX_RECOVERY_ATTEMPTS_EXCEEDED" | "PENDING" | "SUCCESS";

function workflowStatus(status: Status) {
  return { status } as NonNullable<Awaited<ReturnType<typeof DBOS.getWorkflowStatus>>>;
}

const successful: EventDeliveryResult = {
  succeededEventIds: ["event"],
  failedEventIds: [],
  attempts: 1,
};

function awaitOutcome(
  workflowId: string,
  readRecorded: (workflowId: string) => Promise<EventDeliveryResult | null>,
) {
  return retryMechanismStep("events.settlePage", "awaitDelivery", () =>
    awaitDeliveryOutcome(workflowId, readRecorded),
  );
}

afterEach(() => jest.restoreAllMocks());

describe("EventSettlePageWorkflow delivery outcomes", () => {
  it.each(["ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"] as const)(
    "SC-erx1 / SC-l5d9: returns an unknown outcome for %s without blocking the next delivery",
    async (status) => {
      jest.spyOn(DBOS, "getWorkflowStatus").mockResolvedValue(workflowStatus(status));
      const getResult = jest.spyOn(DBOS, "getResult");
      // Fail fast on the regression instead of leaving the test in an infinite retry loop.
      const sleep = jest.spyOn(DBOS, "sleep").mockRejectedValue(new Error("Unexpected retry"));
      const resume = jest.spyOn(DBOS, "resumeWorkflow");
      const readRecorded = jest.fn(async (workflowId: string) =>
        workflowId === "successful" ? successful : null,
      );

      await expect(awaitOutcome("unavailable", readRecorded)).resolves.toEqual({
        kind: "unknown",
        status,
      });
      await expect(awaitOutcome("successful", readRecorded)).resolves.toEqual({
        kind: "result",
        result: successful,
      });

      expect(getResult).not.toHaveBeenCalled();
      expect(sleep).not.toHaveBeenCalled();
      expect(resume).not.toHaveBeenCalled();
    },
  );

  it("SC-hg01: takes the outcome of a finished delivery from the journal when its history is gone", async () => {
    jest.spyOn(DBOS, "getWorkflowStatus").mockResolvedValue(null);
    const getResult = jest.spyOn(DBOS, "getResult");
    const readRecorded = jest.fn(async (workflowId: string) =>
      workflowId === "recorded" ? successful : null,
    );

    await expect(awaitOutcome("recorded", readRecorded)).resolves.toEqual({
      kind: "result",
      result: successful,
    });
    await expect(awaitOutcome("vanished", readRecorded)).resolves.toEqual({
      kind: "unknown",
      status: "MISSING",
    });
    expect(getResult).not.toHaveBeenCalled();
  });

  it("SC-hg02: a wait that outlives the delivery record ends by its deadline and reads the journal", async () => {
    jest.spyOn(DBOS, "getWorkflowStatus").mockResolvedValue(workflowStatus("PENDING"));
    // The record was removed right after the delivery ended: the wait sees nothing until its end.
    const getResult = jest.spyOn(DBOS, "getResult").mockResolvedValue(null);
    const readRecorded = jest
      .fn<(workflowId: string) => Promise<EventDeliveryResult | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(successful);

    await expect(awaitOutcome("delivery", readRecorded)).resolves.toEqual({
      kind: "result",
      result: successful,
    });
    expect(getResult.mock.calls).toEqual([
      ["delivery", 1],
      ["delivery", 2],
    ]);
  });

  it("SC-x4qq: retries a transient wait failure instead of reporting an unknown outcome", async () => {
    const getWorkflowStatus = jest
      .spyOn(DBOS, "getWorkflowStatus")
      .mockRejectedValueOnce(new Error("Temporary database failure"))
      .mockResolvedValueOnce(workflowStatus("SUCCESS"));
    const sleep = jest.spyOn(DBOS, "sleep").mockResolvedValue(undefined);
    const readRecorded = jest.fn(async () => successful);

    await expect(awaitOutcome("delivery", readRecorded)).resolves.toEqual({
      kind: "result",
      result: successful,
    });

    expect(getWorkflowStatus.mock.calls.map(([id]) => id)).toEqual(["delivery", "delivery"]);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(25);
  });
});
