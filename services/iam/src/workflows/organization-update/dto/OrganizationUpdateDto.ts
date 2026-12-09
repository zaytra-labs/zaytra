import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";
import type { Organization } from "../../../repositories/models/authorization.js";

const organizationNameSchema = z
  .string()
  .min(1, "Organization name is required")
  .max(256, "Organization name must be at most 256 characters")
  .transform((name) => name.trim())
  .refine((name) => name.length > 0, "Organization name is required");

/**
 * Organization update input schema
 */
export const organizationUpdateInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  name: organizationNameSchema.optional(),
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
