import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { instantSchema } from "@zaytra/drizzle-query/validation";
import { z } from "zod";
import type { Notifications } from "@zaytra/broker-contracts";

const id = z.string().uuid();
const content = z
  .object({
    reference: id,
    realmId: id,
    applicationId: id,
    purpose: z.enum(["verify", "change", "recovery", "email_otp", "phone_otp"]),
    expiresAt: instantSchema,
  })
  .strict();
const request = z
  .object({
    key: z.enum(["iam.auth.email_verification", "iam.auth.login_code", "iam.auth.password_reset"]),
    projectId: id,
    organizationId: id,
    protectedContent: content,
    recipients: z.tuple([
      z.union([
        z.object({ email: z.string().email() }).strict(),
        z.object({ phone: z.string().regex(/^\+[1-9]\d{6,14}$/u) }).strict(),
      ]),
    ]),
    locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/u),
    idempotencyKey: id,
    data: z
      .object({
        application: z.object({ id }).strict(),
        authentication: z.object({ reference: z.string() }).strict(),
      })
      .strict(),
    subject: z.object({ type: z.literal("applicationAuth"), id }).strict(),
    channels: z.tuple([z.enum(["EMAIL", "SMS"])]),
  })
  .strict();

/** Validate before DBOS builds the workflow input or the idempotency digest. */
export function assertProtectedEnqueue(input: Notifications.EnqueueNotificationParams): void {
  if (!input.key.startsWith("iam.auth.") && input.protectedContent === undefined) {
    return;
  }
  const parsed = request.safeParse(input);
  if (parsed.success) {
    const value = parsed.data;
    const { reference, applicationId, purpose, expiresAt } = value.protectedContent;
    const sms = purpose === "phone_otp";
    const code = sms || purpose === "email_otp";
    const expected = {
      email_otp: "iam.auth.login_code",
      phone_otp: "iam.auth.login_code",
      recovery: "iam.auth.password_reset",
      change: "iam.auth.email_verification",
      verify: "iam.auth.email_verification",
    }[purpose];
    if (
      value.key === expected &&
      value.idempotencyKey === reference &&
      value.subject.id === applicationId &&
      value.data.application.id === applicationId &&
      value.channels[0] === (sms ? "SMS" : "EMAIL") &&
      "phone" in value.recipients[0] === sms &&
      expiresAt > fromEpochMilliseconds(Date.now()) &&
      value.data.authentication.reference ===
        (code ? reference : "https://delivery.invalid/" + reference)
    ) {
      return;
    }
  }
  throw new Error("INVALID_PROTECTED_NOTIFICATION");
}
