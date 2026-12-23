import type { ApplicationUserProjectionField } from "@zaytra/event-contracts";
import { KernelError } from "@zaytra/service-runtime";
import { z } from "zod";

/** The public projection in the order that identifies an update fact. */
export const APPLICATION_USER_PROJECTION_FIELDS = [
  "email",
  "emailVerified",
  "firstName",
  "lastName",
  "phoneNumber",
  "phoneNumberVerified",
] as const satisfies readonly ApplicationUserProjectionField[];

const identity = z.object({
  applicationId: z.uuid(),
  organizationId: z.uuid(),
  applicationUserId: z.string().trim().min(1),
});
const status = z.enum(["active", "blocked"]);

/** The facts by the name of the IAM workflow that publishes them. */
export const applicationUserFactSchemas = {
  applicationUserCreatedEvent: identity,
  applicationUserUpdatedEvent: identity.extend({
    changedFields: z
      .array(z.enum(APPLICATION_USER_PROJECTION_FIELDS))
      .min(1)
      .refine((fields) => new Set(fields).size === fields.length, "Repeated field")
      .transform((fields) => APPLICATION_USER_PROJECTION_FIELDS.filter((f) => fields.includes(f)))
      .readonly(),
    updatedAt: z.iso.datetime(),
  }),
  applicationUserStatusChangedEvent: identity
    .extend({ previousStatus: status, status, changedAt: z.iso.datetime() })
    .refine((fact) => fact.previousStatus !== fact.status, "The status did not change"),
};

type FactSchemas = typeof applicationUserFactSchemas;
export type ApplicationUserFactName = keyof FactSchemas;
export type ApplicationUserFact<K extends ApplicationUserFactName> = z.output<FactSchemas[K]>;

export function parseApplicationUserFact<K extends ApplicationUserFactName>(
  name: K,
  input: unknown,
): ApplicationUserFact<K> {
  const parsed = applicationUserFactSchemas[name].safeParse(input);
  if (!parsed.success) {
    throw new KernelError("Invalid application user fact", "INVALID_INPUT", {
      fact: name,
      fields: parsed.error.issues.map((issue) => issue.path.join(".")),
    });
  }
  return parsed.data as ApplicationUserFact<K>;
}

export type ApplicationUserProvisioningRequiredInput = Readonly<
  ApplicationUserFact<"applicationUserCreatedEvent">
>;
export type ApplicationUserProjectionChangedInput = Readonly<
  ApplicationUserFact<"applicationUserUpdatedEvent">
>;
export type ApplicationUserStatusChangedInput = Readonly<
  ApplicationUserFact<"applicationUserStatusChangedEvent">
>;

/**
 * Post-commit bridge from Better Auth lifecycle hooks to the durable IAM
 * workflow that publishes application-user domain events.
 */
export interface ApplicationUserLifecyclePort {
  registrationCompleted?(
    input: ApplicationUserProvisioningRequiredInput & { sessionId: string },
  ): Promise<void>;
  provisioningRequired(input: ApplicationUserProvisioningRequiredInput): Promise<void>;
  projectionChanged(input: ApplicationUserProjectionChangedInput): Promise<void>;
  statusChanged(input: ApplicationUserStatusChangedInput): Promise<void>;
}
