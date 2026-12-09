import { Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { serviceHasRole } from "@zaytra/service-config";
@Injectable()
export class CleanupScheduler {
  constructor(@InjectBroker("events") private readonly broker: ServiceBroker) {}
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredDLQEntries(): Promise<void> {
    await this.schedule("dlq");
  }
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanupOldDomainEvents(): Promise<void> {
    await this.schedule("events");
  }
  private async schedule(kind: "dlq" | "events"): Promise<void> {
    if (!serviceHasRole("events", "scheduler")) {
      return;
    }
    const period = Math.floor(Date.now() / 86400000);
    await this.broker.startWorkflow(
      "events.cleanupGlobal",
      { kind, period },
      {
        source: "workflow",
        workflowId: `events:cleanup:${kind}:${period}`,
        stepId: "cleanup",
      },
    );
  }
}
