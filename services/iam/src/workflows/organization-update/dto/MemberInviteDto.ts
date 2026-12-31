import { writeDomain } from "../../../authorization/writeDomain.js";
import { UserError } from "@zaytra/service-runtime";
import { z } from "zod";

/**
 * Role assignment schema
 */
export const roleAssignmentSchema = z.object({
  domain: writeDomain,
  role: z.string().min(1, "Role is required"),
});

/**
 * Member invite input schema
 */
export const memberInviteInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  invitedBy: z
    .string()
    .min(1, "Inviting user ID is required")
    .max(128, "Inviting user ID is too long"),
  email: z
    .string()
    .trim()
    .email("Invalid email address")
    .transform((e) => e.toLowerCase()),
  roles: z.array(roleAssignmentSchema).min(1, "At least one role assignment is required"),
});

export type MemberInviteInput = z.infer<typeof memberInviteInputSchema>;

/**
 * Script params (organizationId from input)
 */
export interface MemberInviteParams {
  organizationId: string;
  invitedBy: string;
  email: string;
  roles: Array<{
    domain: string;
    role: string;
  }>;
}

/**
 * Member data returned after invite
 */
export interface InvitedMember {
  id: string;
  userId: string;
  role: string;
  domain: string;
  organizationId: string;
  grantedAt: string;
  grantedBy: string | null;
}

/**
 * Script result
 */
export interface MemberInviteResult {
  membershipId?: string;
  member: InvitedMember | null;
  userErrors: UserError[];
}
