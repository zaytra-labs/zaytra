import { Injectable } from "@nestjs/common";
import { BrokerWorkflows, InjectBroker, ServiceBroker, Workflow } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./ProjectTransactionalStep.js";
@Injectable()
export class FileReferencesCleanupWorkflow extends BrokerWorkflows<{ fileId: string }, void> {
  constructor(@InjectBroker("project") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }
  @Workflow("fileReferencesCleanup")
  async run(input: { fileId: string }): Promise<void> {
    await this.cleanup(input.fileId);
  }
  @TransactionalStep()
  private async cleanup(fileId: string): Promise<void> {
    await this.transactionKernel.repository.projectSettings.clearFileReferences(fileId);
  }
}
