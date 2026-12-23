import type { IAM } from "zaytra/broker";
import type { ServiceBroker } from "zaytra/runtime";
import type { Purpose } from "./MockProvider.js";

// Every session is single-purpose and bound to the current verified owner.
export async function assertOwner(
  broker: ServiceBroker,
  organizationId: string,
  owner: string,
  purpose: Purpose,
) {
  const { items } = await broker.call<IAM.ListOrganizationStatesResult>(
    "iam.listOrganizationStates",
    { organizationId },
  );
  const org = items[0];
  if (
    !org ||
    org.organizationId !== organizationId ||
    org.ownerUserId !== owner ||
    org.lifecycle !== "ACTIVE"
  )
    throw Error("FORBIDDEN");
  const held = org.holds.filter((layer) => layer.active);
  if (purpose === "payment" ? held.length !== 1 || held[0]?.source !== "BILLING" : held.length > 0)
    throw Error("FORBIDDEN");
  await broker.call("iam.getOrganizationOwnerContact", { organizationId, ownerUserId: owner });
}
