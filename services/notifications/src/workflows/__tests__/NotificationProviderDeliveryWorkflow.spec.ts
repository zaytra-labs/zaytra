import { randomUUID } from "node:crypto";
import type { Notifications } from "@zaytra/broker-contracts";
import { BrokerTransportError, KernelError } from "@zaytra/service-runtime";
import {
  deliverToProvider,
  classifyProviderError,
} from "../NotificationProviderDeliveryWorkflow.js";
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

describe("Protected notification step history", () => {
  it("SC-d9sa only retries transport failures known to precede a send", () => {
    for (const code of ["BROKER_TRANSPORT_ERROR", "BROKER_UNAVAILABLE"]) {
      const error = (outcome: "not-applied" | "unknown") =>
        new BrokerTransportError("Unavailable", { code, outcome });
      expect(classifyProviderError(error("not-applied"))).toMatchObject({
        kind: "TEMPORARY",
        retryable: true,
        unknown: false,
      });
      for (const failure of [
        error("unknown"),
        { code },
        { code, details: { outcome: "unknown", safeToRetry: true } },
      ]) {
        expect(classifyProviderError(failure)).toMatchObject({
          kind: "UNKNOWN",
          retryable: false,
          unknown: true,
        });
      }
    }
    for (const code of [
      "STEP_TIMEOUT",
      "BROKER_INTERNAL_ERROR",
      "BROKER_DEADLINE_EXCEEDED",
      "BROKER_INVALID_RESPONSE",
      "BROKER_HTTP_ERROR",
    ]) {
      expect(classifyProviderError({ code, details: { safeToRetry: true } })).toMatchObject({
        kind: "UNKNOWN",
        retryable: false,
        unknown: true,
      });
    }
  });

  it.each(["SMS", "EMAIL"] as const)(
    "SC-d9s4 keeps %s value out of success, failure and retry records",
    async (channel) => {
      const projectId = randomUUID(),
        deliveryId = randomUUID(),
        reference = randomUUID();
      const sms = channel === "SMS";
      const secret = sms
        ? "917856"
        : "https://iam.example.test/password/reset?token=synthetic-ticket";
      const protectedContent: Notifications.ProtectedNotificationContent = {
        reference,
        purpose: sms ? "phone_otp" : "recovery",
        realmId: randomUUID(),
        applicationId: randomUUID(),
        expiresAt: new Date(Date.now() + 90000).toISOString(),
      };
      const common = {
        deliveryId,
        projectId,
        metadata: { protectedContent },
        idempotencyKey: providerIdempotencyKey(deliveryId, route.installationId),
        correlationId: reference,
      };
      const delivery: Notifications.NotificationDeliveryInput = sms
        ? {
            ...common,
            channel: "SMS",
            notificationKey: "iam.auth.login_code",
            to: "+12025550129",
            encoding: "GSM_7",
            segmentCount: 1,
            text: "Code " + reference,
          }
        : {
            ...common,
            channel: "EMAIL",
            notificationKey: "iam.auth.password_reset",
            to: [{ email: "recipient@example.org" }],
            subject: "Reset",
            text: "https://delivery.invalid/" + reference,
          };
      const input = { delivery, projectId, route };
      const history: unknown[] = [input];
      const calls: string[] = [];
      const broker = {
        call: async (
          _action: string,
          params: { input: Notifications.NotificationDeliveryInput },
        ) => {
          calls.push(params.input.idempotencyKey);
          history.push(params);
          if (calls.length === 1) {
            throw Object.assign(new Error(secret), {
              code: secret,
              details: { kind: "TEMPORARY", body: secret, safeToRetry: true },
            });
          }
          return {
            appCode: route.appCode,
            installationId: route.installationId,
            data: {
              providerCode: secret,
              state: "ACCEPTED",
              providerMessageId: secret,
              responseCode: secret,
            },
          };
        },
      };
      try {
        await deliverToProvider(broker as never, input);
        throw new Error("Expected temporary failure");
      } catch (error) {
        expect(error).toMatchObject({
          code: "PROTECTED_NOTIFICATION_FAILED",
          details: { kind: "TEMPORARY", safeToRetry: true },
        });
        history.push({ error, message: (error as Error).message });
      }
      const result = await deliverToProvider(broker as never, input);
      expect(result.receipt).toEqual({ state: "ACCEPTED", providerCode: route.appCode });
      history.push(result);
      expect(JSON.stringify(history).includes(secret)).toBe(false);
      for (const kind of ["UNKNOWN", "TEMPORARY", "PERMANENT"] as const) {
        const failed = {
          call: async () => {
            throw new KernelError(
              "Protected notification delivery failed",
              "PROTECTED_NOTIFICATION_FAILED",
              { kind, safeToRetry: kind === "TEMPORARY" },
              { retryable: kind === "TEMPORARY" },
            );
          },
        };
        await expect(deliverToProvider(failed, input)).rejects.toMatchObject({
          details: { kind, safeToRetry: kind === "TEMPORARY" },
        });
      }
      protectedContent.expiresAt = new Date(0).toISOString();
      await expect(deliverToProvider(broker as never, input)).rejects.toMatchObject({
        details: { kind: "PERMANENT" },
      });
      expect(calls).toEqual([common.idempotencyKey, common.idempotencyKey]);
    },
  );
});
