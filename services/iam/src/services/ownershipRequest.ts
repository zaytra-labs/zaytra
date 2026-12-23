import { encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import { hashContent } from "@zaytra/service-runtime";
import type {
  OwnershipReply as Reply,
  OwnershipInput as Input,
} from "../workflows/ownership-proposal/dto/index.js";
import type {
  WorkflowAuthorizationContext,
  WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { Kernel } from "../kernel/Kernel.js";
import { operatorProfile } from "../repositories/user/operatorAccess.js";
import type { Applied } from "./OperatorFacts.js";
import {
  initiate,
  OwnershipRefusal,
  type OwnerRequest,
} from "../repositories/organization/ownership.js";

export type OwnershipDecision =
  { id: string; fact: Applied } | { rejection: OwnershipRefusal["code"] };

export async function applyOwnershipRequest(
  kernel: Kernel,
  ctx: WorkflowExecutionContext,
  auth: WorkflowAuthorizationContext,
  request: OwnerRequest,
) {
  return kernel.repository.commandResults.once<OwnershipDecision>(
    ctx,
    "ownershipProposal",
    async () => {
      if (!(await kernel.applicationTokenValidation.verifyWorkflowGrant(auth))) {
        return { rejection: "FORBIDDEN" };
      }
      const db = kernel.repository.txManager.getConnection();
      let id: string;
      try {
        id = await initiate(db, auth, request);
      } catch (error) {
        if (error instanceof OwnershipRefusal) {
          return { rejection: error.code };
        }
        throw error;
      }
      const operator = auth.kind === "operator" ? auth : undefined;
      const role = operator ? (await operatorProfile(db, operator.subject))?.role : null;
      if (operator && !role) {
        throw Error("OPERATOR_ACCESS_DENIED");
      }
      const subject = {
        type: request.kind === "invite" ? "OwnerInvitation" : "OwnershipProposal",
        id,
      };
      const proposal = operator ? "initiateOwnership" : "proposeOwnership";
      const fact: Applied = {
        eventType: "ownershipRequested",
        command: request.kind === "invite" ? "inviteOwner" : proposal,
        target: id,
        actor: auth.subject,
        source: operator ? "OPERATOR" : "TENANT",
        role: role ?? null,
        epoch: operator?.roleEpoch ?? null,
        ...(request.kind === "propose" ? { organizationId: request.target } : {}),
        application: await kernel.repository.commandResults.application(subject, [0], "ownership"),
      };
      return { id, fact };
    },
  );
}

export async function startOwnership(
  kernel: Kernel,
  auth: WorkflowAuthorizationContext,
  request: OwnerRequest,
  commandKey: string,
) {
  commandKey = commandKey.trim();
  if (!commandKey || commandKey.length > 200) {
    throw Error("INVALID_COMMAND_KEY");
  }
  const target = request.kind === "invite" ? kernel.workflow.instanceId : request.target;
  const result = await kernel.getServices().broker.runWorkflow<Reply, Input>(
    "iam.ownershipProposal",
    { auth, request },
    {
      source: "client",
      apiKeyId: JSON.stringify([auth.kind, auth.subject, request.kind, target]),
      clientKey: commandKey,
      requestHash: hashContent(request),
    },
    {
      queueName: "aggregate_mutations",
      enqueueOptions: { queuePartitionKey: target + ":organization:" + target },
    },
  );
  if ("rejection" in result) {
    throw new OwnershipRefusal(result.rejection);
  }
  return encodeGlobalIdByType(
    result.id,
    request.kind === "invite" ? "OwnerInvitation" : "OwnershipProposal",
  );
}
