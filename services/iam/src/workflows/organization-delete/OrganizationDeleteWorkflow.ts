import { Inject, Injectable } from "@nestjs/common";
import {
  InjectBroker,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { LifecycleInput } from "../../services/lifecycle/contracts.js";
import { LifecycleWorkflow } from "../lifecycle/LifecycleWorkflow.js";

@Injectable()
export class OrganizationDeleteWorkflow extends LifecycleWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker, @Inject(Kernel) kernel: Kernel) {
    super(broker, kernel);
  }
  @Workflow("organizationDelete")
  run(input: LifecycleInput, ctx?: WorkflowExecutionContext) {
    if (input.change.kind !== "delete" || !!input.change.projectId) {
      throw Error("Invalid organization deletion target");
    }
    return this.execute(input, ctx);
  }
}
