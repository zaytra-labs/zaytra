import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";

/**
 * Ownership transfer input schema
 */
export const ownershipTransferInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  proposalId: z.uuid(),
  newOwnerId: z.string().min(1, "New owner ID is required"),
});

export type OwnershipTransferInput = z.infer<typeof ownershipTransferInputSchema>;

/**
 * Script params
 */
export interface OwnershipTransferParams {
  organizationId: string;
  proposalId: string;
  newOwnerId: string;
}

/**
 * Script result
 */
export interface OwnershipTransferResult {
  success: boolean;
  userErrors: UserError[];
}
