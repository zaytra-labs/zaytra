import { z } from "zod";

export const scheduleNoticeSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "admin.ops.scheduleNotice.subjectRequired")
    .max(160, "admin.ops.scheduleNotice.subjectInvalid")
    .regex(/^[^\r\n]+$/, "admin.ops.scheduleNotice.subjectInvalid"),
  text: z
    .string()
    .trim()
    .min(1, "admin.ops.scheduleNotice.textRequired")
    .max(8192, "admin.ops.scheduleNotice.textTooLong"),
  /** ISO instant. */
  sendAt: z.string({ message: "admin.ops.scheduleNotice.dateRequired" }),
});

export type ScheduleNoticeFormValues = z.infer<typeof scheduleNoticeSchema>;
