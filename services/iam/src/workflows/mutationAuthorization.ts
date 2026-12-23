import { commandAuthorization, canonicalWriteId } from "../services/commandAuthorization.js";
import { domainOf, scopeOf } from "../authorization/accessScope.js";
import { organizationGate, reject, type OperationGate } from "../authorization/operationAccess.js";
import type { ServiceContext } from "../context/types.js";
import type { Repository } from "../repositories/Repository.js";
import {
  AuthorizationError,
  type UserError,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../kernel/types.js";
import {
  authorizeInputSchema,
  type AuthorizeInput,
} from "../scripts/organization/dto/AuthorizeDto.js";
import { mutationPolicies } from "./mutationPolicies.js";

export { mutationPolicies };
export type MutationPermission = Readonly<AuthorizeInput>;
type MutationPolicy = (typeof mutationPolicies)[keyof typeof mutationPolicies];
type Actor = {
  readonly userId: string;
  readonly organizationId: string;
  readonly projectId?: string;
};

function forbidden({ resource, action }: MutationPermission | MutationPolicy): UserError {
  return { code: "FORBIDDEN", message: `Access denied: ${resource}:${action}`, field: null };
}

/** Bind the command to the signed identity on every entry, including replay. */
export function bindMutationPolicy(
  policy: MutationPolicy,
  command: Actor | { readonly organizationId: string; readonly context: Actor },
  context: WorkflowExecutionContext | undefined,
): MutationPermission {
  const { resource, action } = policy;
  const auth = context?.authorization;
  if (
    !auth ||
    auth.kind !== "tenant" ||
    !auth.subject?.trim() ||
    !auth.organizationId ||
    context?.scope.kind !== "organization" ||
    context.scope.organizationId !== auth.organizationId ||
    context.scope.projectId !== auth.projectId
  ) {
    throw new AuthorizationError(
      [
        {
          code: "UNAUTHENTICATED",
          message: "Verified workflow authorization is required",
          field: null,
        },
      ],
      resource,
      action,
    );
  }
  const nestedActor = "context" in command;
  const actor = nestedActor ? command.context : command;
  const projectScoped = "projectPath" in policy;
  if (
    nestedActor !== (policy.subjectPath === "context.userId") ||
    !actor ||
    auth.subject !== actor.userId ||
    auth.organizationId !== command.organizationId ||
    auth.organizationId !== actor.organizationId ||
    (projectScoped && (!auth.projectId || auth.projectId !== actor.projectId))
  ) {
    throw new AuthorizationError([forbidden(policy)], resource, action);
  }
  return authorizeInputSchema.parse({
    subject: auth.subject,
    organizationId: auth.organizationId,
    domain: projectScoped ? `project:${auth.projectId}` : policy.domain,
    resource,
    action,
  });
}

/** Match the selected project again at the actual write boundary, including workflow recovery. */
export async function projectCommand(
  repository: Repository,
  workflow: Pick<ServiceContext, "workflowAuthorization">,
  context: IamRunScriptContext,
  access: MutationPermission,
  operation: "projectCreate" | "projectDelete" | "projectUpdate",
) {
  const { userId: actorId, organizationId, projectId } = context;
  const auth = workflow.workflowAuthorization;
  if (!canonicalWriteId.safeParse(projectId).success) {
    return reject(0, "INVALID_INPUT", "Invalid project ID", ["projectId"]);
  }
  const policy = mutationPolicies[operation];
  const edit = operation === "projectUpdate";
  const gate: OperationGate = edit
    ? {
        position: 0,
        request: {
          scope: scopeOf(organizationId, `project:${projectId}`),
          resource: "project.profile",
          action: "write",
        },
      }
    : organizationGate(
        organizationId,
        "org.projects",
        policy.action,
        0,
        operation === "projectCreate" ? "member" : undefined,
      );
  if (
    !auth ||
    auth.kind !== "tenant" ||
    auth.subject !== actorId ||
    auth.organizationId !== organizationId ||
    (edit && auth.projectId !== projectId) ||
    access.subject !== actorId ||
    access.organizationId !== organizationId ||
    access.resource !== policy.resource ||
    access.action !== policy.action ||
    access.domain !== domainOf(gate.request.scope)
  ) {
    return reject(0, "FORBIDDEN", "Project command does not match the verified workflow");
  }
  const decision = await commandAuthorization(
    repository,
    {
      actorId,
      organizationId,
      gates: [gate],
      pairs:
        operation === "projectDelete" ? [{ userId: actorId, domain: `project:${projectId}` }] : [],
    },
    "project",
  );
  if (
    decision.kind === "ready" &&
    operation !== "projectCreate" &&
    !decision.authorization.snapshot.projects.some((p) => p.id === projectId)
  ) {
    return reject(0, "NOT_FOUND", "Project not found", ["projectId"]);
  }
  return decision;
}
