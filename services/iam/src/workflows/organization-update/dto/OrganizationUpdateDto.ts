import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";
import type { Organization } from "../../../repositories/models/authorization.js";

import { slugSchema, organizationNameSchema } from "../../../authorization/organizationInput.js";

/**
 * Organization update input schema
 */
export const organizationUpdateInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  name: slugSchema.optional(),
  displayName: organizationNameSchema.optional(),
  logoId: z.string().uuid("Invalid logo ID").nullable().optional(),
});

export type OrganizationUpdateInput = z.infer<typeof organizationUpdateInputSchema>;

/**
 * Script params
 */
export interface OrganizationUpdateParams {
  organizationId: string;
  name?: string;
  displayName?: string;
  logoId?: string | null;
}

/**
 * Script result
 */
export interface OrganizationUpdateResult {
  organization: Organization | null;
  userErrors: UserError[];
}
