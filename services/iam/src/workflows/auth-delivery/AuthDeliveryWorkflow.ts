import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  InjectBroker,
  ServiceBroker,
  Workflow,
  SideEffectStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { AttemptOutcome, DeliveryAttempt } from "./dto/DeliveryAttempt.js";
import { TransactionalStep } from "../IamTransactionalStep.js";

/** Only the outbox lease is replayed. Each attempt reopens the original, still-live proof. */
@Injectable()
export class AuthDeliveryWorkflow extends BrokerWorkflows<DeliveryAttempt, void> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel() {
    return Kernel.getInstance();
  }

  @Workflow("authDelivery")
  async run(input: DeliveryAttempt): Promise<void> {
    const outcome = await this.send(input);
    await this.record(input, outcome);
  }

  @SideEffectStep({ retry: { maxAttempts: 1, intervalSeconds: 1, backoffRate: 1 } })
  private send(input: DeliveryAttempt) {
    return this.transactionKernel.authDelivery.send(input);
  }

  @TransactionalStep()
  private record(input: DeliveryAttempt, outcome: AttemptOutcome) {
    return this.transactionKernel.authDelivery.record(input, outcome);
  }
}
