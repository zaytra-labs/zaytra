import { GraphQLError } from "graphql";

export type BillingRefusal =
  | "BILLING_BUSY"
  | "SUBSCRIPTION_EXISTS"
  | "CHECKOUT_COMPLETED"
  | "CHECKOUT_CLOSED"
  | "QUANTITY_CHANGED"
  | "RETURN_ADDRESS_NOT_ALLOWED"
  | "PLAN_CHANGE_SCHEDULED"
  | "PLAN_CHANGE_UNAVAILABLE"
  | "UPGRADE_UNPAID"
  | "PLAN_PERIOD_DIFFERS"
  | "PAYMENT_METHOD_UNSUPPORTED";

// The gateway publishes only the message of a BAD_USER_INPUT error, so it carries the reason.
export function refuse(reason: BillingRefusal): never {
  throw new GraphQLError(reason, { extensions: { code: "BAD_USER_INPUT" } });
}
