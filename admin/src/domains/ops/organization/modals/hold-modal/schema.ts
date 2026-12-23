import { z } from "zod";

/** IAM accepts one line of at most 240 characters without `@`, so no address ends up in a hold. */
export const holdSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "admin.ops.hold.reasonRequired")
    .max(240, "admin.ops.hold.reasonTooLong")
    .regex(/^[^@\r\n]+$/, "admin.ops.hold.reasonInvalid"),
});

export type HoldFormValues = z.infer<typeof holdSchema>;
