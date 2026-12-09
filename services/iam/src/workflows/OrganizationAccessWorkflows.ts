import { TransactionalStep } from "./IamTransactionalStep.js";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import {
  AssignRoleScript,
  type AssignRoleScriptParams,
  CreateRolesScript,
  MemberAccessRemoveScript,
  MemberInviteScript,
  MemberRemoveScript,
  MemberRoleChangeScript,
  type MemberRoleChangeScriptParams,
  OwnershipTransferScript,
} from "../scripts/organization/index.js";
import type {
  AssignRoleParams,
  AssignRoleResult,
} from "../scripts/organization/dto/AssignRoleDto.js";
import type {
  CreateRolesParams,
  CreateRolesResult,
} from "../scripts/organization/dto/CreateRolesDto.js";
import type {
  MemberAccessRemoveParams,
  MemberAccessRemoveResult,
} from "../scripts/organization/dto/MemberAccessRemoveDto.js";
import type {
  MemberInviteParams,
  MemberInviteResult,
} from "../scripts/organization/dto/MemberInviteDto.js";
import type {
  MemberRemoveParams,
  MemberRemoveResult,
} from "../scripts/organization/dto/MemberRemoveDto.js";
import type {
  MemberRoleChangeParams,
  MemberRoleChangeResult,
} from "../scripts/organization/dto/MemberRoleChangeDto.js";
import type {
  OwnershipTransferParams,
  OwnershipTransferResult,
} from "../scripts/organization/dto/OwnershipTransferDto.js";

abstract class OrganizationAccessWorkflow extends BrokerWorkflows {
  get transactionKernel(): Kernel {
    return this.kernel;
  }
  protected get kernel(): Kernel {
    return Kernel.getInstance();
  }
}

@Injectable()
export class CreateRolesWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("createRoles")
  @Policy<CreateRolesParams>({
    resource: "org.projects",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(input: CreateRolesParams): Promise<CreateRolesResult> {
    return this.execute(input);
  }

  @TransactionalStep()
  private execute(input: CreateRolesParams): Promise<CreateRolesResult> {
    return this.kernel.runScript(CreateRolesScript, input);
  }
}

@Injectable()
export class AssignRoleWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("assignRole")
  @Policy<AssignRoleParams>({
    resource: "org.projects",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(
    input: AssignRoleParams,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<AssignRoleResult> {
    const actorId = workflowActor(input.organizationId, workflowContext);
    const result = await this.execute({ ...input, actorId });
    return result;
  }

  @TransactionalStep()
  private execute(input: AssignRoleScriptParams): Promise<AssignRoleResult> {
    return this.kernel.runScript(AssignRoleScript, input);
  }
}

@Injectable()
export class MemberInviteWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("memberInvite")
  @Policy<MemberInviteParams>({
    resource: "org.members",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(
    input: MemberInviteParams,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<MemberInviteResult> {
    const invitedBy = workflowActor(input.organizationId, workflowContext);
    return this.execute({ ...input, invitedBy });
  }

  @TransactionalStep()
  private execute(input: MemberInviteParams): Promise<MemberInviteResult> {
    return this.kernel.runScript(MemberInviteScript, input);
  }
}

@Injectable()
export class MemberRemoveWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("memberRemove")
  @Policy<MemberRemoveParams>({
    resource: "org.members",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(input: MemberRemoveParams): Promise<MemberRemoveResult> {
    return this.execute(input);
  }

  @TransactionalStep()
  private execute(input: MemberRemoveParams): Promise<MemberRemoveResult> {
    return this.kernel.runScript(MemberRemoveScript, input);
  }
}

@Injectable()
export class MemberRoleChangeWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("memberRoleChange")
  @Policy<MemberRoleChangeParams>({
    resource: "org.members",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(
    input: MemberRoleChangeParams,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<MemberRoleChangeResult> {
    const actorId = workflowActor(input.organizationId, workflowContext);
    const result = await this.execute({ ...input, actorId });
    return result;
  }

  @TransactionalStep()
  private execute(input: MemberRoleChangeScriptParams): Promise<MemberRoleChangeResult> {
    return this.kernel.runScript(MemberRoleChangeScript, input);
  }
}

@Injectable()
export class MemberAccessRemoveWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("memberAccessRemove")
  @Policy<MemberAccessRemoveParams>({
    resource: "org.members",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(input: MemberAccessRemoveParams): Promise<MemberAccessRemoveResult> {
    return this.execute(input);
  }

  @TransactionalStep()
  private execute(input: MemberAccessRemoveParams): Promise<MemberAccessRemoveResult> {
    return this.kernel.runScript(MemberAccessRemoveScript, input);
  }
}

@Injectable()
export class OwnershipTransferWorkflow extends OrganizationAccessWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("ownershipTransfer")
  @Policy<OwnershipTransferParams>({
    resource: "org.members",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(input: OwnershipTransferParams): Promise<OwnershipTransferResult> {
    return this.execute(input);
  }

  @TransactionalStep()
  private execute(input: OwnershipTransferParams): Promise<OwnershipTransferResult> {
    return this.kernel.runScript(OwnershipTransferScript, input);
  }
}

function workflowActor(organizationId: string, workflowContext?: WorkflowExecutionContext): string {
  const authorization = workflowContext?.authorization;
  if (
    !authorization ||
    authorization.kind !== "admin" ||
    authorization.organizationId !== organizationId ||
    !authorization.subject.trim()
  ) {
    throw new Error("Verified workflow actor is required");
  }
  return authorization.subject;
}
