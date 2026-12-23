import { dispatchIntegrationMutation } from "@zaytra/service-runtime/platform";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  InjectBroker,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { lifecycleIdentity } from "../../services/lifecycle/commands.js";
import type { LifecycleInput, LifecycleResult } from "../../services/lifecycle/contracts.js";

@Injectable()
export class DispatchHoldGlobalWorkflow extends BrokerWorkflows<LifecycleInput, LifecycleResult> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("dispatchHoldGlobal")
  async run(input: LifecycleInput, ctx?: WorkflowExecutionContext) {
    const { authority, change } = input;
    if (
      authority.kind !== "integration" ||
      change.projectId ||
      (change.kind !== "setHold" && change.kind !== "clearHold")
    ) {
      throw Error("FORBIDDEN");
    }
    return this.dispatch(input, ctx);
  }

  @ChildWorkflowStep()
  private dispatch(input: LifecycleInput, ctx?: WorkflowExecutionContext) {
    const org = input.change.organizationId;
    return dispatchIntegrationMutation<LifecycleResult>(
      this.broker,
      ctx,
      "iam.tenantLifecycle",
      input,
      lifecycleIdentity(input),
      org + ":organization:" + org,
    );
  }
}
