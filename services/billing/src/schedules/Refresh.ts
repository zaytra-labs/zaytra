import { Interval, ServiceSchedule, runtimeOf } from "@zaytra/service-framework";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { billing, type Billing } from "../billing.js";
import { identity } from "../context.js";

const period = 15 * 60 * 1000;
export async function connect(broker: ServiceBroker, b: Billing) {
  if (b.platform && !(await broker.call<boolean>("billing.intakeReady", {}))) {
    return;
  }
  const input = {
    bucket: String(Math.floor(Date.now() / period)),
    scope: b.scope,
    broker: !!b.platform,
  };
  await broker.startWorkflow("billing.refreshGlobal", input, identity(b.scope, "refresh", input));
}
export class Refresh extends ServiceSchedule {
  @Interval(15 * 60 * 1000)
  async refresh() {
    const runtime = runtimeOf(this);
    if (runtime.services.billing) {
      await connect(this.broker, billing(runtime));
    }
  }
}
