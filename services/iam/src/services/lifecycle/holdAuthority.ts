import { AsyncLocalStorage } from "node:async_hooks";
import type { BrokerCallContext, ServiceBroker } from "@zaytra/service-runtime";
import { hashContent } from "@zaytra/service-runtime";
import {
  billingContactGranted,
  billingService,
  type Authority,
  type Change,
  type LifecycleResult,
} from "./contracts.js";

type Operator = Extract<Authority, { kind: "operator" }>;
type Hold = Extract<Change, { kind: "setHold" | "clearHold" }>;
type Operation = Hold["kind"];

// The Ops resolver and the IAM action are served by the same API. Bind one local
// call to the verified operation. Neither HTTP nor broker data carries this grant.
const local = new AsyncLocalStorage<{ auth: Operator; kind: Operation; digest: string }>();

export function operatorHold(
  broker: ServiceBroker,
  auth: Operator,
  { kind, ...change }: Hold,
  key: string,
) {
  const input = { ...change, commandKey: key };
  return local.run({ auth, kind, digest: hashContent(input) }, () =>
    broker.call<LifecycleResult>("iam." + kind, input),
  );
}

function serviceAction(ctx: BrokerCallContext) {
  return ctx.caller.kind === "action" && !ctx.eventHandler && !ctx.app && !ctx.adminContext;
}

export function billingCaller(ctx: BrokerCallContext) {
  return (
    serviceAction(ctx) &&
    !!ctx.caller.service &&
    ctx.caller.service !== "iam" &&
    ctx.caller.service === billingService()
  );
}

export function contactReader(ctx: BrokerCallContext) {
  return billingCaller(ctx) && billingContactGranted();
}

export function allowedHoldCaller(ctx: BrokerCallContext) {
  return (
    billingCaller(ctx) || (serviceAction(ctx) && ctx.caller.service === "iam" && !!local.getStore())
  );
}

export function holdAuthority(ctx: BrokerCallContext, kind: Operation, input: unknown): Authority {
  if (billingCaller(ctx)) {
    return { kind: "integration", service: ctx.caller.service };
  }
  const binding = local.getStore();
  if (
    !binding ||
    !serviceAction(ctx) ||
    ctx.caller.service !== "iam" ||
    binding.kind !== kind ||
    binding.digest !== hashContent(input)
  ) {
    throw Error("FORBIDDEN");
  }
  return binding.auth;
}
