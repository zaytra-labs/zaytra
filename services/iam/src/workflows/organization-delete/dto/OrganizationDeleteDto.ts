import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";

/**
 * Organization delete input schema
 */
export const organizationDeleteInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
});

export type OrganizationDeleteInput = z.infer<typeof organizationDeleteInputSchema>;

/**
 * Workflow script params
 */
export interface OrganizationDeleteParams {
  organizationId: string;
}

/**
 * Script result
 */
export interface OrganizationDeleteResult {
  deletedOrganizationId: string | null;
  userErrors: UserError[];
}
