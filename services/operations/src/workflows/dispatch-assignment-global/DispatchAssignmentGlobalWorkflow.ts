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
import { assignmentIdentity } from "../../kernel/AssignmentReceipts.js";
import type {
  ApplyEntitlementsInput as Request,
  ApplyEntitlementsResult as Result,
} from "../apply-entitlements/dto/index.js";

@Injectable()
export class DispatchAssignmentGlobalWorkflow extends BrokerWorkflows<Request, Result> {
  constructor(@InjectBroker("operations") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("dispatchAssignmentGlobal")
  async run(request: Request, ctx?: WorkflowExecutionContext) {
    if (request.operator || request.change.kind !== "assign") {
      throw Error("FORBIDDEN");
    }
    return this.dispatch(request, ctx);
  }

  @ChildWorkflowStep()
  private dispatch(request: Request, ctx?: WorkflowExecutionContext) {
    const org = request.change.target;
    return dispatchIntegrationMutation<Result>(
      this.broker,
      ctx,
      "operations.applyEntitlements",
      request,
      assignmentIdentity(request),
      org + ":entitlement:" + org,
    );
  }
}
