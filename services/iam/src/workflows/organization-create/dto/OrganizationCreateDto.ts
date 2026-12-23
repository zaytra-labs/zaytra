import { z } from "zod";
import type { UserError } from "../../../kernel/BaseScript.js";
import type { Organization } from "../../../repositories/models/authorization.js";

import { slugSchema, organizationNameSchema } from "../../../authorization/organizationInput.js";

/**
 * Organization create input schema
 */
export const organizationCreateInputSchema = z.object({
  name: slugSchema,
  displayName: organizationNameSchema,
});

export const organizationCreateScriptInputSchema = organizationCreateInputSchema.extend({
  invitationId: z.uuid().optional(),
  provisionId: z.string().optional(),
  instanceId: z.string().optional(),
  organizationId: z.string().uuid("Invalid organization ID"),
});

export type OrganizationCreateInput = z.infer<typeof organizationCreateInputSchema>;

/**
 * Workflow script params
 */
export interface OrganizationCreateParams {
  invitationId?: string;
  provisionId?: string;
  instanceId?: string;
  name: string;
  displayName: string;
}

export interface OrganizationProvisioningParams {
  readonly organizationId: string;
}

export type OrganizationCreateScriptParams = OrganizationCreateParams &
  OrganizationProvisioningParams;

/**
 * Script result
 */
export interface OrganizationCreateResult {
  organization: Organization | null;
  userErrors: UserError[];
}
