import type { Apps } from "@zaytra/broker-contracts";
import {
  existingAttemptOutcome,
  providerIdempotencyKey,
} from "../NotificationProviderDeliveryWorkflow.js";

const route = {
  appCode: "zaytra-smtp",
  installationId: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
} as Apps.CapabilityRoute;

describe("NotificationProviderDeliveryWorkflow outcomes of an open attempt", () => {
  it("returns the accepted attempt without a new send (SC-d7p3)", () => {
    expect(
      existingAttemptOutcome(
        { id: "a", status: "ACCEPTED", providerCode: "smtp", providerMessageId: "<m@x>" },
        route,
      ),
    ).toEqual({
      status: "ACCEPTED",
      providerCode: "smtp",
      providerSlotId: route.installationId,
      providerMessageId: "<m@x>",
    });
  });

  it("returns UNKNOWN for an unknown attempt (SC-d7p6)", () => {
    expect(
      existingAttemptOutcome({ id: "a", status: "UNKNOWN", errorCode: "SMS_TIMEOUT" }, route),
    ).toMatchObject({ status: "UNKNOWN", errorCode: "SMS_TIMEOUT", providerCode: "zaytra-smtp" });
  });

  it("returns UNKNOWN for an attempt another run is sending", () => {
    expect(existingAttemptOutcome({ id: "a", status: "STARTED" }, route)).toMatchObject({
      status: "UNKNOWN",
      errorCode: "PROVIDER_ATTEMPT_IN_PROGRESS",
    });
  });

  it("derives one idempotency key per delivery and installation (BR-d7p8)", () => {
    expect(providerIdempotencyKey("d1", "i1")).toBe("d1:i1");
    expect(providerIdempotencyKey("d1", "i1")).toBe(providerIdempotencyKey("d1", "i1"));
    expect(providerIdempotencyKey("d1", "i2")).not.toBe(providerIdempotencyKey("d1", "i1"));
  });
});
