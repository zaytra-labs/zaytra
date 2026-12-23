import { z } from "zod";

/** Access periods in hours. IAM accepts at most one year; only an Owner may be permanent. */
export const PERMANENT = "permanent";
const ACCESS_PERIODS = ["8", "24", "720", "2160", "8760", PERMANENT] as const;
export type AccessPeriod = (typeof ACCESS_PERIODS)[number];

export function inviteOperatorSchema(self: string | undefined) {
  return z
    .object({
      userId: z
        .string()
        .trim()
        .min(1, "admin.ops.inviteOperator.userRequired")
        .refine((userId) => userId !== self, "admin.ops.inviteOperator.notSelf"),
      role: z.string().min(1, "admin.ops.inviteOperator.roleRequired"),
      purpose: z
        .string()
        .trim()
        .min(1, "admin.ops.inviteOperator.purposeRequired")
        .max(240, "admin.ops.inviteOperator.purposeTooLong")
        .regex(/^[^@\r\n]+$/, "admin.ops.inviteOperator.purposeInvalid"),
      period: z.enum(ACCESS_PERIODS),
    })
    .refine(({ role, period }) => period !== PERMANENT || role === "Owner", {
      path: ["period"],
      message: "admin.ops.inviteOperator.permanentOwner",
    });
}

export type InviteOperatorFormValues = z.infer<ReturnType<typeof inviteOperatorSchema>>;
