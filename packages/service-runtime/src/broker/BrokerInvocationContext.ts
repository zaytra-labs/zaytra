import { AsyncLocalStorage } from "node:async_hooks";
import type { BrokerCallContext } from "./BrokerCallContext.js";
import { KernelError } from "../types.js";

const brokerInvocationStorage = new AsyncLocalStorage<BrokerCallContext>();

export function runWithBrokerContext<T>(context: BrokerCallContext, callback: () => T): T {
  return brokerInvocationStorage.run(context, callback);
}

export function currentBrokerCorrelationId(): string | undefined {
  return brokerInvocationStorage.getStore()?.correlationId ?? correlationSource?.().correlationId;
}

export function isEventHandlerContext(context = brokerInvocationStorage.getStore()): boolean {
  return context?.caller.kind === "event" || context?.eventHandler === true;
}

export function assertEventDeliveryWaitAllowed(context = brokerInvocationStorage.getStore()): void {
  if (isEventHandlerContext(context)) {
    throw new KernelError(
      "Event handlers cannot wait for event delivery; publish with events.emit or startWorkflow instead",
      "EVENT_DELIVERY_WAIT_FORBIDDEN",
    );
  }
}

export function currentBrokerTransportContext(): BrokerCallContext["transportContext"] {
  return (
    brokerInvocationStorage.getStore()?.transportContext ?? correlationSource?.().transportContext
  );
}

/** Outgoing boundaries may have a newer child span than the incoming carrier. */
export function outgoingBrokerTransportContext(): BrokerCallContext["transportContext"] {
  return (
    correlationSource?.().transportContext ?? brokerInvocationStorage.getStore()?.transportContext
  );
}

let correlationSource:
  (() => Pick<BrokerCallContext, "correlationId" | "transportContext">) | undefined;
export function configureBrokerCorrelationSource(
  source: NonNullable<typeof correlationSource>,
): () => void {
  if (correlationSource) {
    throw new Error("Broker correlation source already configured");
  }
  correlationSource = source;
  return () => {
    if (correlationSource === source) {
      correlationSource = undefined;
    }
  };
}
