import { z } from "zod";

/** Workflow control records one line of at most 512 characters as the audit reason. */
export const disclosePayloadSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "admin.ops.disclosePayload.reasonRequired")
    .max(512, "admin.ops.disclosePayload.reasonTooLong")
    .regex(/^[^\r\n]+$/, "admin.ops.disclosePayload.reasonInvalid"),
});

export type DisclosePayloadFormValues = z.infer<typeof disclosePayloadSchema>;
