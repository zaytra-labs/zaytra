import { Injectable } from "@nestjs/common";
import { getConfig } from "@zaytra/service-config";
import {
  Action,
  BrokerActions,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { authorizeProbe, iamCaller, iamSecurityInput } from "../domain/IamSecurity.js";
import { assertIamSecurityReady, recordIamSecurity } from "../repositories/IamSecurity.js";
import { platformAction, persistPlatformAction } from "../domain/PlatformAction.js";

@Injectable()
export class PlatformActions extends BrokerActions {
  constructor(@InjectBroker("audit") broker: ServiceBroker) {
    super(broker);
  }

  @Action("recordIamSecurity", { allowCaller: iamCaller })
  async recordIamSecurity(input: unknown, context: BrokerCallContext) {
    const { security, workflow } = Kernel.getInstance();
    const event = iamSecurityInput(input, context, workflow.instanceId);
    return recordIamSecurity(security.db, workflow.instanceId, event, context.deadline);
  }

  @Action("iamSecurityReady", { allowCaller: iamCaller })
  async iamSecurityReady(input: unknown, context: BrokerCallContext) {
    const { security, workflow } = Kernel.getInstance();
    authorizeProbe(input, context, workflow.instanceId);
    return assertIamSecurityReady(security.db, workflow.instanceId, context.deadline);
  }

  @Action("recordPlatformAction")
  async recordPlatformAction(input: unknown, context: BrokerCallContext) {
    const instanceId = getConfig().workflows?.instance_id;
    if (!instanceId) {
      throw new Error("Missing audit instance");
    }
    const action = platformAction(input, context, instanceId);
    return persistPlatformAction(Kernel.getInstance().db, action);
  }
}
