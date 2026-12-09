import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  Workflow,
  WorkflowStep,
  InjectBroker,
  ServiceBroker,
} from "@zaytra/service-runtime";
@Injectable()
export class EventCleanupGlobalWorkflow extends BrokerWorkflows<
  { kind: "dlq" | "events"; period: number },
  void
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("cleanupGlobal")
  async run({ kind }: { kind: "dlq" | "events"; period: number }): Promise<void> {
    while (await this.cleanupBatch(kind)) {
      /* Each completed batch is durable. */
    }
  }
  @WorkflowStep()
  private async cleanupBatch(kind: "dlq" | "events"): Promise<number> {
    const result = await this.broker.call<{ deleted: number }>(
      kind === "dlq" ? "events.cleanupDLQ" : "events.cleanupDomainEvents",
      kind === "dlq" ? { batchSize: 1000 } : { batchSize: 5000, retentionDays: 90 },
    );
    return result.deleted;
  }
}
