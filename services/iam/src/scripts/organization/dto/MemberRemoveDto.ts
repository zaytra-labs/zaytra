import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";

/**
 * Member remove input schema
 */
export const memberRemoveInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  userId: z.string().min(1, "User ID is required"),
});

export type MemberRemoveInput = z.infer<typeof memberRemoveInputSchema>;

/**
 * Script params
 */
export interface MemberRemoveParams {
  organizationId: string;
  userId: string;
}

/**
 * Script result
 */
export interface MemberRemoveResult {
  removedMemberId: string | null;
  userErrors: UserError[];
}
