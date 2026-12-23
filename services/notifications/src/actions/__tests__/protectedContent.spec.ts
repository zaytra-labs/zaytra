import { randomUUID } from "node:crypto";
import type { Notifications } from "@zaytra/broker-contracts";
import { assertProtectedEnqueue } from "../protectedContent.js";

describe("Protected enqueue before the workflow boundary", () => {
  it.each(["verify", "recovery", "change", "email_otp", "phone_otp"] as const)(
    "accepts only a reference for %s",
    (purpose) => {
      const reference = randomUUID(),
        applicationId = randomUUID();
      const sms = purpose === "phone_otp",
        otp = sms || purpose === "email_otp";
      const protectedContent = {
        purpose,
        reference,
        applicationId,
        realmId: randomUUID(),
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      };
      const emailKey =
        purpose === "recovery" ? "iam.auth.password_reset" : "iam.auth.email_verification";
      const message: Notifications.EnqueueNotificationParams = {
        protectedContent,
        organizationId: randomUUID(),
        projectId: randomUUID(),
        subject: { type: "applicationAuth", id: applicationId },
        key: otp ? "iam.auth.login_code" : emailKey,
        recipients: sms ? [{ phone: "+12025550124" }] : [{ email: "owner@example.test" }],
        channels: sms ? ["SMS"] : ["EMAIL"],
        locale: "en",
        idempotencyKey: reference,
        data: {
          application: { id: applicationId },
          authentication: { reference: otp ? reference : "https://delivery.invalid/" + reference },
        },
      };
      expect(() => assertProtectedEnqueue(message)).not.toThrow();
      for (const patch of [
        { data: { ...message.data, otp: "186275" } },
        {
          data: {
            ...message.data,
            authentication: { reference: "https://iam.example.test/secret" },
          },
        },
        { protectedContent: undefined },
        { protectedContent: { ...protectedContent, expiresAt: new Date(0).toISOString() } },
        { recipients: [...message.recipients!, ...message.recipients!] },
        { idempotencyKey: randomUUID() },
        { subject: { type: "applicationAuth", id: randomUUID() } },
        { correlationId: "186275" },
      ]) {
        expect(() => assertProtectedEnqueue({ ...message, ...patch })).toThrow(
          /^INVALID_PROTECTED_NOTIFICATION$/u,
        );
      }
    },
  );
});
