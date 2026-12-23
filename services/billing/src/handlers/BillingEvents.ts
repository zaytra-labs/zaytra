import { EventHandler, type BrokerCallContext } from "@zaytra/service-runtime";
import type { EventHandlerResponse } from "@zaytra/event-contracts";
import { ServiceEventHandlers, runtimeOf } from "@zaytra/service-framework";
import { billing } from "../billing.js";
import { identity } from "../context.js";
import { subscriptions, type Fact } from "../lifecycle.js";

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
    ) {
      return { success: false, error: { message: "Invalid billing scope", retryable: false } };
    }
    try {
      if (!runtimeOf(this).services.billing) {
        return { success: true };
      }
      const { scope, platform } = billing(runtimeOf(this));
      if (!platform) {
        return { success: true };
      }
      await this.broker.runWorkflow(
        "billing.receive",
        { scope, fact: event },
        identity(scope, "notice", event),
      );
      return { success: true };
    } catch {
      return {
        success: false,
        error: { message: "Unable to accept notification", retryable: true },
      };
    }
  }
}
