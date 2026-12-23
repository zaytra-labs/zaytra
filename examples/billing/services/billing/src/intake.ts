import { hashContent, type ServiceBroker } from "zaytra/runtime";
import type { Notice } from "./contracts.js";

export function receive(broker: ServiceBroker, notice: Notice) {
  // Acknowledge only after the short inbox transaction and a durable enqueue. A failed
  // attempt can restart. A conflicting body still meets the original unique event ID in SQL.
  return broker.runWorkflow("billing.receiveGlobal", notice, {
    source: "content",
    operation: "receive",
    resourceId: hashContent([notice.instance, notice.source, notice.id]),
    content: notice,
    onFailed: "restart",
  });
}

export function enqueue(
  broker: ServiceBroker,
  notice: Pick<Notice, "instance" | "org" | "id"> & {
    source: Notice["source"] | "reconnect";
  },
) {
  const { instance, org, source, id } = notice;
  return broker.startWorkflow(
    "billing.reconcileGlobal",
    { instance, org },
    {
      source: "content",
      operation: "reconcile",
      resourceId: org,
      content: { instance, org, source, id },
      onFailed: "restart",
    },
  );
}

export const subscriptions = [
  "organization.activated",
  "organization.ownerChanged",
  "organization.holdChanged",
  "organization.deletionRequested",
  "organization.restored",
  "organization.purged",
  "operations.entitlementsApplied",
] as const;
