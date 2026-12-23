import { EventHandler, type BrokerCallContext } from "zaytra/runtime";
import type { EventHandlerResponse } from "zaytra/events";
import { ServiceEventHandlers } from "zaytra/service";
import { receive, subscriptions } from "../intake.js";
import type { Fact } from "../contracts.js";

export class BillingEvents extends ServiceEventHandlers {
  @EventHandler(subscriptions, { retry: { maxAttempts: 10 } })
  async accept({ event }: { event: Fact }, ctx: BrokerCallContext): Promise<EventHandlerResponse> {
    const instance = this.broker.getWorkflowRegistry().instanceId;
    const org = event.payload.organizationId;
    const entitlement = event.eventType === "operations.entitlementsApplied";
    if (
      ctx.caller.kind !== "event" ||
      ctx.app ||
      ctx.caller.service !== (entitlement ? "operations" : "iam") ||
      event.source !== ctx.caller.service ||
      event.subject.id !== org ||
      (entitlement
        ? event.context.organizationId !== org || event.context.instanceId
        : event.context.instanceId !== instance || event.context.organizationId)
    )
      return { success: false, error: { message: "Invalid billing scope", retryable: false } };
    try {
      await receive(this.broker, { instance, org, source: "platform", id: event.eventId, event });
      return { success: true };
    } catch {
      return {
        success: false,
        error: { message: "Unable to accept notification", retryable: true },
      };
    }
  }
}
