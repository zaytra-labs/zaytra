import { Injectable } from "@nestjs/common";
import type { Project } from "@zaytra/broker-contracts";
import { BrokerActions, InjectBroker, ServiceBroker, Action } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import {
  GetCurrentProjectScript,
  type GetCurrentProjectParams,
  type GetCurrentProjectResult,
  GetProjectByIdScript,
  type GetProjectByIdParams,
  type GetProjectByIdResult,
  GetProjectProfileScript,
} from "../scripts/index.js";
/**
 * Project broker actions registered with @Action decorator.
 * Each method decorated with @Action is automatically registered
 * as a broker action when the module initializes.
 */
@Injectable()
export class ProjectBrokerActions extends BrokerActions {
  constructor(@InjectBroker("project") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  /**
   * Action: getCurrentProject - get project by slug
   */
  @Action("getCurrentProject")
  async getCurrentProject(params: GetCurrentProjectParams): Promise<GetCurrentProjectResult> {
    return this.kernel.runScript(GetCurrentProjectScript, params);
  }

  /**
   * Action: getProjectById - get project by ID
   */
  @Action("getProjectById")
  async getProjectById(params: GetProjectByIdParams): Promise<GetProjectByIdResult> {
    return this.kernel.runScript(GetProjectByIdScript, params);
  }

  /**
   * Action: getProjectProfile - contacts, business address and brand of an active project, as
   * notifications show them to recipients outside the project.
   */
  @Action("getProjectProfile", { readOnly: true })
  async getProjectProfile(
    params: Project.GetProjectProfileParams,
  ): Promise<Project.GetProjectProfileResult> {
    return this.kernel.runScript(GetProjectProfileScript, params);
  }
}
