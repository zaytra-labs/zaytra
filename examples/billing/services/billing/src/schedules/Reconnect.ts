import { Cron, ServiceSchedule } from "zaytra/service";
import type { ServiceBroker } from "zaytra/runtime";

export async function connect(broker: ServiceBroker) {
  // Coalesce scheduler replicas. An interrupted scan retains its last accepted page.
  if (!(await broker.call<boolean>("billing.intakeReady", {}))) return;
  const bucket = String(Math.floor(Date.now() / 300_000));
  await broker.startWorkflow(
    "billing.scanGlobal",
    { bucket },
    {
      source: "content",
      operation: "scan",
      resourceId: bucket,
      content: { bucket },
      onFailed: "restart",
    },
  );
}

export class Reconnect extends ServiceSchedule {
  @Cron("0 */5 * * * *")
  async scan() {
    await connect(this.broker);
  }
}
