import { z } from "zod";
import type { ProjectDefaultsFormValues } from "../../types";

export const projectDefaultsSchema: z.ZodType<
  ProjectDefaultsFormValues,
  ProjectDefaultsFormValues
> = z.object({
  timezone: z.string(),
});
