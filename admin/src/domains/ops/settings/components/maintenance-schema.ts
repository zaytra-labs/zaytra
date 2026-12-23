import { z } from "zod";

/** Operations requires a banner whenever maintenance is on. */
export const maintenanceSchema = z
  .object({
    maintenance: z.boolean(),
    banner: z.string().trim().max(512, "admin.ops.maintenance.bannerTooLong"),
  })
  .refine((value) => !value.maintenance || value.banner.length > 0, {
    path: ["banner"],
    message: "admin.ops.maintenance.bannerRequired",
  });

export type MaintenanceFormValues = z.infer<typeof maintenanceSchema>;
