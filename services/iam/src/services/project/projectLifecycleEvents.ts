import { emitIamEvent } from "../emitIamEvent.js";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit, type AggregateMutationAuditChange } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  type ServiceBroker,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { Project } from "../../repositories/models/project.js";

export interface ProjectEventTarget {
  readonly organizationId: string;
  readonly projectId: string;
  readonly userId?: string;
}

type ProjectChange =
  | {
      readonly eventType: "projectCreated";
      readonly identity: Readonly<Pick<Project, "name" | "displayName" | "status">>;
    }
  | {
      readonly eventType: "projectUpdated";
      readonly changes: readonly AggregateMutationAuditChange[];
    }
  | { readonly eventType: "projectDeleted" };

const eventOperations = {
  projectCreated: { action: "CREATE", command: "projectCreate" },
  projectUpdated: { action: "UPDATE", command: "projectUpdate" },
  projectDeleted: { action: "DELETE", command: "projectDelete" },
} as const;

function auditChanges(change: ProjectChange): readonly AggregateMutationAuditChange[] {
  switch (change.eventType) {
    case "projectCreated":
      return [
        { path: "name", kind: "SET", after: { state: "VISIBLE", value: change.identity.name } },
        { path: "displayName", kind: "SET", after: { state: "OMITTED" } },
        { path: "status", kind: "SET", after: { state: "VISIBLE", value: change.identity.status } },
      ];
    case "projectDeleted":
      return [{ path: "project", kind: "REMOVE", before: { state: "OMITTED" } }];
    case "projectUpdated":
      return change.changes;
  }
}

function lifecycleEvent(
  application: import("@zaytra/event-contracts").CommandApplicationFact,
  change: ProjectChange,
  { organizationId, projectId }: ProjectEventTarget,
) {
  const { eventType } = change;
  const { action, command } = eventOperations[eventType];
  const target = { type: GlobalIdEntity.Project, id: projectId };
  const audit = aggregateMutationAudit(eventType, {
    projectId,
    applications: [application],
    action,
    command,
    aggregate: target,
    operations: [
      {
        position: 0,
        type: action === "UPDATE" ? "identityUpdate" : command,
        action,
        target,
        changes: auditChanges(change),
      },
    ],
  });
  switch (change.eventType) {
    case "projectCreated":
      return {
        eventType: change.eventType,
        audit,
        payload: {
          projectId,
          organizationId,
          name: change.identity.name,
          displayName: change.identity.displayName,
        },
      };
    case "projectDeleted":
      return { eventType: change.eventType, audit, payload: { projectId, organizationId } };
    case "projectUpdated":
      return { eventType: change.eventType, audit, payload: { projectId } };
  }
}

export async function publishProject(
  broker: ServiceBroker,
  input: ProjectEventTarget,
  change: ProjectChange,
  application: import("@zaytra/event-contracts").CommandApplicationFact,
  context?: WorkflowExecutionContext,
) {
  const { organizationId, projectId, userId } = input;
  await emitIamEvent(
    broker,
    {
      ...lifecycleEvent(application, change, input),
      context: { organizationId, userId },
      subject: { type: GlobalIdEntity.Project, id: projectId },
      actor: userId ? { type: "user", id: userId } : { type: "system", id: "iam" },
      emitKey: `project:${projectId}`,
    },
    {
      source: "workflow",
      workflowId: context!.commandId!,
      stepId: change.eventType,
      callId: projectId,
      organizationId,
    },
    { workflowContext: eventWorkflowContext(organizationId, context) },
  );
}
