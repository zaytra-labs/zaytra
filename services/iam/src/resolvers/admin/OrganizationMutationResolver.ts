import { OwnershipRefusal } from "../../repositories/organization/ownership.js";
import { startOwnership } from "../../services/ownershipRequest.js";
import { organizationGlobalId } from "./organizationGlobalId.js";
import { membershipRead } from "../../services/membershipRead.js";
import { deletionPayload, tenantDelete } from "./deletion.js";
import { organizationContext } from "./organizationContext.js";

import type { RoleView } from "../../repositories/organization/roleViews.js";
import type { UserRole } from "../../repositories/models/authorization.js";
import { z } from "zod";
import { organizationCreateInputSchema } from "../../workflows/organization-create/dto/OrganizationCreateDto.js";
import { validateOperation } from "../../workflows/organization-update/validateOperation.js";
import { ZodResolver } from "@zaytra/graphql-resolver";
import { AuthorizationError } from "@zaytra/service-runtime";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type {
  OrganizationCreateResult,
  OrganizationCreateWorkflowInput,
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationAggregateUpdateWorkflowResult,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
} from "../../workflows/index.js";
import { IAM_AGGREGATE_MUTATIONS_QUEUE } from "../../workflows/index.js";
import { OrganizationOperationType } from "../../api/graphql-admin/generated/types.js";
import type {
  OrganizationCreateInput,
  MutationProposeOwnershipArgs,
  MutationOrganizationDeleteArgs,
  MutationOrganizationUpdateArgs,
  OrganizationUpdateInput,
} from "../../api/graphql-admin/generated/types.js";
import { OrganizationCreateInputSchema } from "../../api/graphql-admin/generated/schemas.js";
const commandKeySchema = z.string().trim().min(1).max(200);
function invalidCommandKey(field: string[]) {
  return organizationUserError(
    "INVALID_INPUT",
    "Command key must contain 1 to 200 characters",
    field,
  );
}
type OrganizationUserError = { code: string; message: string; field: string[] | null };

type ResultEntities = {
  members: Map<string, { assignment: UserRole; role: string }>;
  roles: Map<string, RoleView>;
};

function organizationOperationType(
  operation: OrganizationUpdateOperationResult,
): OrganizationOperationType {
  if (operation.type === "fields") {
    return OrganizationOperationType.Fields;
  }
  if (operation.type === "ownership") {
    return OrganizationOperationType.Ownership;
  }
  if (
    operation.type === "roleCreate" ||
    operation.type === "roleUpdate" ||
    operation.type === "roleDelete"
  ) {
    return OrganizationOperationType.Role;
  }
  return OrganizationOperationType.Member;
}

const memberInputKey = {
  INVITE: "invite",
  REMOVE: "remove",
  GRANT_ACCESS: "grantAccess",
  CHANGE_ROLE: "changeRole",
  REMOVE_ACCESS: "removeAccess",
} as const satisfies Record<
  NonNullable<OrganizationUpdateInput["members"]>[number]["action"],
  string
>;

/**
 * OrganizationMutation field owner.
 * Handles organization and member operations.
 */
export class OrganizationMutationResolver extends IAMType<Record<string, never>> {
  async proposeOwnership(args: MutationProposeOwnershipArgs) {
    const failure = (code: string, message: string, field: string) => ({
      proposalId: null,
      userErrors: [organizationUserError(code, message, [field])],
    });
    const key = commandKeySchema.safeParse(args.commandKey);
    if (!key.success) {
      return { proposalId: null, userErrors: [invalidCommandKey(["commandKey"])] };
    }
    let target: string;
    let recipient: string;
    try {
      target = z
        .uuid()
        .parse(organizationGlobalId(args.organizationId, GlobalIdEntity.Organization));
    } catch {
      return failure("INVALID_ID", "Invalid organization ID", "organizationId");
    }
    try {
      recipient = organizationGlobalId(args.recipientId, GlobalIdEntity.User);
    } catch {
      return failure("INVALID_ID", "Invalid recipient ID", "recipientId");
    }
    try {
      const ctx = organizationContext(this.$ctx.adminContext, target);
      if (!ctx) {
        return failure("FORBIDDEN", "Organization access required", "organizationId");
      }
      if (recipient === ctx.user.id) {
        return failure("INVALID_TRANSFER", "Select a different administrator", "recipientId");
      }
      const proposalId = await startOwnership(
        this.$ctx.kernel,
        {
          kind: "tenant",
          mode: "TENANT",
          organizationId: target,
          sessionId: ctx.sessionId,
          subject: ctx.user.id,
          grant: ctx.grant,
          admittedAt: Date.now(),
        },
        { kind: "propose", target, recipient },
        key.data,
      );
      return { proposalId, userErrors: [] };
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return { proposalId: null, userErrors: error.errors };
      }
      if (error instanceof OwnershipRefusal && error.code === "INVALID_TRANSFER") {
        return failure(
          "INVALID_TRANSFER",
          "Select an active organization administrator",
          "recipientId",
        );
      }
      if (error instanceof OwnershipRefusal && error.code === "FORBIDDEN") {
        return failure("FORBIDDEN", "Verified owner access required", "organizationId");
      }
      throw error;
    }
  }

  /** Create an organization or accept a verified invitation. */
  @ZodResolver(OrganizationCreateInputSchema())
  async organizationCreate(args: { input: OrganizationCreateInput }) {
    const { input } = args;
    const { kernel } = this.$ctx;
    const broker = kernel.getServices().broker;

    const { adminContext, currentUser } = this.$ctx;
    const userId = currentUser?.id;
    if (
      !userId ||
      !adminContext ||
      adminContext.user.id !== userId ||
      adminContext.sessionId !== currentUser.sessionId
    ) {
      return {
        organization: null,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to create an organization",
            field: null,
          },
        ],
      };
    }

    const key = commandKeySchema.nullish().safeParse(input.commandKey);
    if (!key.success) {
      return { organization: null, userErrors: [invalidCommandKey(["input", "commandKey"])] };
    }
    const fields = organizationCreateInputSchema.safeParse(input);
    if (!fields.success) {
      return {
        organization: null,
        userErrors: fields.error.issues.map((issue) =>
          organizationUserError("INVALID_INPUT", issue.message, [
            "input",
            ...issue.path.map(String),
          ]),
        ),
      };
    }
    let invitationId: string | undefined;
    try {
      if (input.invitationId != null) {
        invitationId = z.uuid().parse(organizationGlobalId(input.invitationId, "OwnerInvitation"));
      }
    } catch {
      return {
        organization: null,
        userErrors: [
          organizationUserError("INVALID_ID", "Invalid invitation ID", ["input", "invitationId"]),
        ],
      };
    }
    const organization = { invitationId, ...fields.data };
    const workflowInput: OrganizationCreateWorkflowInput = {
      ...organization,
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        locale: "en",
      },
    };
    const result = await broker.runWorkflow<
      OrganizationCreateResult,
      OrganizationCreateWorkflowInput
    >(
      "iam.organizationCreate",
      workflowInput,
      key.data
        ? { source: "client", clientKey: key.data, apiKeyId: "organizationCreate" }
        : {
            source: "time-window",
            actorId: userId,
            resourceId: input.name,
            operation: "organizationCreate",
            content: organization,
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
      {
        adminContext,
      },
    );

    return {
      organization: result.organization
        ? await this.resolvers.organization(result.organization.id)
        : null,
      userErrors: result.userErrors.map((e) => ({
        code: e.code ?? "UNKNOWN_ERROR",
        message: e.message,
        field: e.field,
      })),
    };
  }

  /**
   * Update organization (name, displayName, logo).
   * The workflow validates and links a new logo before persisting its ID.
   */
  async organizationUpdate(args: MutationOrganizationUpdateArgs) {
    let organizationId: string;
    try {
      organizationId = z
        .uuid()
        .parse(organizationGlobalId(args.organizationId, GlobalIdEntity.Organization))
        .toLowerCase();
    } catch {
      const error = organizationUserError("INVALID_ID", "Invalid organization ID", [
        "organizationId",
      ]);
      return { organization: null, operationResults: [], userErrors: [error] };
    }
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      const error = organizationUserError("UNAUTHENTICATED", "User must be authenticated", null);
      return { organization: null, operationResults: [], userErrors: [error] };
    }
    const context = {
      requestId: this.$ctx.requestId,
      requestTimestamp: this.$ctx.requestTimestamp,
      userId: actorId,
      organizationId,
      locale: "en" as const,
    };
    const key = args.operations.ownership
      ? commandKeySchema.safeParse(args.operations.ownership.commandKey)
      : undefined;
    if (key && !key.success) {
      return {
        organization: null,
        operationResults: [],
        userErrors: [invalidCommandKey(["operations", "ownership", "commandKey"])],
      };
    }
    const mapped = mapOrganizationUpdateOperations(
      organizationId,
      actorId,
      context,
      args.operations,
    );
    if (mapped.userErrors.length > 0) {
      return { organization: null, operationResults: [], userErrors: mapped.userErrors };
    }
    const workflowInput: OrganizationAggregateUpdateWorkflowInput = {
      organizationId,
      operations: mapped.operations,
      context,
    };
    let result: OrganizationAggregateUpdateWorkflowResult;
    try {
      result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<
          OrganizationAggregateUpdateWorkflowResult,
          OrganizationAggregateUpdateWorkflowInput
        >(
          "iam.organizationUpdate",
          workflowInput,
          key
            ? { source: "client", clientKey: key.data, apiKeyId: "ownership" }
            : {
                source: "time-window",
                organizationId,
                actorId,
                resourceId: organizationId,
                operation: "organizationUpdate",
                content: {
                  operations: workflowInput.operations.map(organizationOperationSemanticContent),
                },
                requestTimestamp: this.$ctx.requestTimestamp,
                windowMs: 5_000,
              },
          {
            adminContext: organizationContext(adminContext, organizationId),
            queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
            enqueueOptions: {
              queuePartitionKey: `${organizationId}:organization:${organizationId}`,
            },
          },
        );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { organization: null, operationResults: [], userErrors: error.errors };
    }
    if (result.organization && result.organization.id !== organizationId) {
      throw new Error("Inconsistent organization outcome");
    }
    const entities = result.organization
      ? await this.readResultEntities(organizationId, actorId, result.operationResults)
      : null;
    return {
      organization: entities ? await this.resolvers.organization(organizationId) : null,
      operationResults: await Promise.all(
        result.operationResults.map((operation, position) =>
          this.mapOrganizationOperationResult(organizationId, operation, entities, position),
        ),
      ),
      userErrors: result.userErrors,
    };
  }

  private async readResultEntities(
    organizationId: string,
    actorId: string,
    operations: readonly OrganizationUpdateOperationResult[],
  ) {
    const {
      kernel: { repository },
      loaders,
    } = this.$ctx;
    const refs = operations.flatMap((op) => {
      if (!["memberInvite", "memberAccessGrant", "memberRoleChange"].includes(op.type)) {
        return [];
      }
      const id = op.memberId ?? op.member?.id;
      const ref = op.assignment ?? op.member;
      if (
        !id ||
        !ref?.userId ||
        !ref.domain ||
        (op.type !== "memberInvite" && id !== op.entityId)
      ) {
        throw new Error("Missing assignment reference");
      }
      return [{ id, domain: ref.domain }];
    });
    loaders.organization.clear(organizationId);
    loaders.member.clearAll();
    loaders.rolesByDomain.clearAll();
    loaders.role.clearAll();
    const roleRefs = operations.flatMap((op) =>
      op.type !== "roleDelete" && op.role && op.entityId
        ? [{ organizationId, ...op.role, roleId: op.entityId }]
        : [],
    );
    return membershipRead<ResultEntities>(
      repository,
      organizationId,
      actorId,
      [...refs, ...roleRefs].map((r) => r.domain),
      async (access) => {
        const members: ResultEntities["members"] = new Map();
        const roles: ResultEntities["roles"] = new Map();
        // Keep readiness, current membership and the role view on the same read snapshot.
        const views = await Promise.all(
          roleRefs.filter((r) => access.ready(r.domain)).map((r) => loaders.role.load(r)),
        );
        for (const view of views) {
          if (view) {
            roles.set(view.id, view);
          }
        }
        if (!access.canReadMembers) {
          return { members, roles };
        }
        const ids = [...new Set(refs.filter((r) => access.ready(r.domain)).map((r) => r.id))];
        if (ids.length) {
          for (const row of await repository.role.findAssignmentsByIds(organizationId, ids)) {
            members.set(row.assignment.id, row);
          }
        }
        return { members, roles };
      },
    );
  }

  private async mapOrganizationOperationResult(
    organizationId: string,
    operation: OrganizationUpdateOperationResult,
    entities: ResultEntities | null,
    position: number,
  ) {
    const id = operation.memberId ?? operation.member?.id;
    const current = id && entities?.members.get(id);
    const recorded =
      operation.member ??
      (current && operation.assignment
        ? {
            id: current.assignment.id,
            domain: operation.assignment.domain,
            userId: operation.assignment.userId,
            organizationId,
            role: current.role,
          }
        : undefined);
    const member =
      recorded &&
      current &&
      recorded.organizationId === organizationId &&
      current.assignment.domain === recorded.domain &&
      current.assignment.userId === recorded.userId
        ? await this.resolvers.member({ ...recorded, ...current })
        : null;
    const type = organizationOperationType(operation);
    const entityType = {
      fields: GlobalIdEntity.Organization,
      ownership: GlobalIdEntity.User,
      memberInvite: "OrganizationMember",
      memberRemove: "OrganizationMember",
      memberAccessGrant: GlobalIdEntity.Member,
      memberRoleChange: GlobalIdEntity.Member,
      memberAccessRemove: GlobalIdEntity.Member,
      roleCreate: GlobalIdEntity.Role,
      roleUpdate: GlobalIdEntity.Role,
      roleDelete: GlobalIdEntity.Role,
    } as const;
    const entityId = operation.entityId
      ? encodeGlobalIdByType(operation.entityId, entityType[operation.type])
      : null;
    // A later position may have removed the role, or its name may have been reused.
    const view = operation.entityId && entities?.roles.get(operation.entityId);
    const role =
      view && operation.role && operation.type !== "roleDelete"
        ? await this.resolvers.role({ organizationId, ...operation.role, roleId: view.id, view })
        : null;
    return {
      type,
      position,
      role,
      applied: operation.applied,
      entityId,
      member,
      errors: operation.errors,
    };
  }

  async organizationDelete(args: MutationOrganizationDeleteArgs) {
    let organizationId: string;
    try {
      organizationId = z
        .uuid()
        .parse(organizationGlobalId(args.organizationId, GlobalIdEntity.Organization))
        .toLowerCase();
    } catch {
      return {
        organizationId: null,
        userErrors: [
          organizationUserError("INVALID_ID", "Invalid organization ID", ["organizationId"]),
        ],
      };
    }
    if (!this.$ctx.adminContext) {
      return {
        organizationId: null,
        userErrors: [organizationUserError("UNAUTHENTICATED", "Sign in to request deletion", null)],
      };
    }
    try {
      const result = await tenantDelete(
        this.$ctx.kernel,
        this.$ctx.adminContext,
        { kind: "delete", organizationId, handle: args.handle },
        args.commandKey,
      );
      if (!result.error) {
        this.$ctx.loaders.organization.clear(organizationId);
        this.$ctx.loaders.project.clearAll();
      }
      return deletionPayload(result, "organizationId", args.organizationId);
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { organizationId: null, userErrors: error.errors };
    }
  }
}

function organizationUserError(
  code: string,
  message: string,
  field: string[] | null,
): OrganizationUserError {
  return { code, message, field };
}

function mapOrganizationUpdateOperations(
  organizationId: string,
  actorId: string,
  context: OrganizationAggregateUpdateWorkflowInput["context"],
  input: OrganizationUpdateInput,
): { operations: OrganizationUpdateOperation[]; userErrors: OrganizationUserError[] } {
  const operations: OrganizationUpdateOperation[] = [];
  const userErrors: OrganizationUserError[] = [];
  if (input.fields) {
    if (
      input.fields.name === undefined &&
      input.fields.displayName === undefined &&
      input.fields.logoId === undefined
    ) {
      userErrors.push(
        organizationUserError(
          "INVALID_INPUT",
          "Organization fields operation must contain at least one field",
          ["operations", "fields"],
        ),
      );
    }
    for (const key of ["name", "displayName"] as const) {
      if (input.fields[key] === null) {
        userErrors.push(
          organizationUserError("INVALID_INPUT", "Expected a string", [
            "operations",
            "fields",
            key,
          ]),
        );
      }
    }
    let logoId: string | null | undefined;
    if (input.fields.logoId !== undefined) {
      if (input.fields.logoId !== null) {
        try {
          logoId = z
            .uuid()
            .parse(organizationGlobalId(input.fields.logoId, GlobalIdEntity.File))
            .toLowerCase();
        } catch {
          userErrors.push(
            organizationUserError("INVALID_ID", "Invalid logo ID", [
              "operations",
              "fields",
              "logoId",
            ]),
          );
        }
      } else {
        logoId = null;
      }
    }
    if (
      input.fields.name !== undefined ||
      input.fields.displayName !== undefined ||
      input.fields.logoId !== undefined
    ) {
      operations.push({
        type: "fields",
        fieldPath: ["operations", "fields"],
        command: {
          organizationId,
          name: input.fields.name ?? undefined,
          displayName: input.fields.displayName?.trim(),
          logoId,
          context,
        },
      });
    }
  }
  if (input.ownership) {
    try {
      operations.push({
        type: "ownership",
        fieldPath: ["operations", "ownership"],
        command: {
          organizationId,
          newOwnerId: actorId,
          proposalId: z
            .uuid()
            .parse(organizationGlobalId(input.ownership.proposalId, "OwnershipProposal")),
        },
      });
    } catch {
      userErrors.push(
        organizationUserError("INVALID_ID", "Invalid proposal ID", [
          "operations",
          "ownership",
          "proposalId",
        ]),
      );
    }
  }
  for (const [memberIndex, member] of (input.members ?? []).entries()) {
    const memberPath = ["operations", "members", String(memberIndex)];
    const key = memberInputKey[member.action];
    const fieldPath = [...memberPath, key];
    const selected = member[key];
    if (
      !selected ||
      Object.values(memberInputKey).some((other) => other !== key && member[other] != null)
    ) {
      userErrors.push(
        organizationUserError(
          "INVALID_INPUT",
          `Member operation ${member.action} requires exactly its matching input`,
          memberPath,
        ),
      );
      continue;
    }
    try {
      if (member.action === "INVITE" && member.invite) {
        operations.push({
          type: "memberInvite",
          fieldPath,
          command: {
            organizationId,
            invitedBy: actorId,
            email: member.invite.email.trim().toLowerCase(),
            roles: member.invite.roles,
          },
        });
      } else if (member.action === "REMOVE" && member.remove) {
        operations.push({
          type: "memberRemove",
          fieldPath,
          command: {
            organizationId,
            userId: organizationGlobalId(member.remove.userId, GlobalIdEntity.User),
          },
        });
      } else if (member.action === "GRANT_ACCESS" && member.grantAccess) {
        operations.push({
          type: "memberAccessGrant",
          fieldPath,
          command: {
            organizationId,
            userId: organizationGlobalId(member.grantAccess.userId, GlobalIdEntity.User),
            domain: member.grantAccess.domain,
            role: member.grantAccess.role,
          },
        });
      } else if (member.action === "CHANGE_ROLE" && member.changeRole) {
        operations.push({
          type: "memberRoleChange",
          fieldPath,
          command: {
            organizationId,
            userId: organizationGlobalId(member.changeRole.userId, GlobalIdEntity.User),
            domain: member.changeRole.domain,
            role: member.changeRole.role,
          },
        });
      } else if (member.action === "REMOVE_ACCESS" && member.removeAccess) {
        operations.push({
          type: "memberAccessRemove",
          fieldPath,
          command: {
            organizationId,
            userId: organizationGlobalId(member.removeAccess.userId, GlobalIdEntity.User),
            domain: member.removeAccess.domain,
          },
        });
      }
    } catch {
      userErrors.push(
        organizationUserError("INVALID_ID", "Invalid member operation user ID", [
          ...fieldPath,
          "userId",
        ]),
      );
    }
  }
  for (const [index, item] of (input.roles ?? []).entries()) {
    const path = ["operations", "roles", String(index)];
    const branch = { CREATE: "create", UPDATE: "update", DELETE: "delete" } as const;
    const key = branch[item.action];
    if (!item[key] || Object.keys(item).some((name) => name !== "action" && name !== key)) {
      userErrors.push(
        organizationUserError("INVALID_INPUT", "Supply exactly the matching role input", path),
      );
      continue;
    }
    const fieldPath = [...path, key];
    if (item.action === "CREATE" && item.create) {
      const { name, domain, displayName, description, permissions } = item.create;
      operations.push({
        type: "roleCreate",
        fieldPath,
        command: {
          organizationId,
          name,
          domain,
          displayName,
          description: description ?? undefined,
          permissions,
        },
      });
      continue;
    }
    const selected = item.update ?? item.delete;
    let roleId: string;
    try {
      roleId = z
        .uuid()
        .parse(organizationGlobalId(selected!.roleId, GlobalIdEntity.Role))
        .toLowerCase();
    } catch {
      userErrors.push(
        organizationUserError("INVALID_ID", "Invalid role ID", [...fieldPath, "roleId"]),
      );
      continue;
    }
    if (item.action === "UPDATE" && item.update) {
      const { displayName, description, permissions } = item.update.operations;
      operations.push({
        type: "roleUpdate",
        fieldPath,
        command: {
          organizationId,
          roleId,
          operations: {
            displayName: displayName ?? undefined,
            description: description ?? undefined,
            permissions: permissions ?? undefined,
          },
        },
      });
    } else {
      operations.push({ type: "roleDelete", fieldPath, command: { organizationId, roleId } });
    }
  }
  if (operations.length === 0 && userErrors.length === 0) {
    userErrors.push(
      organizationUserError("INVALID_INPUT", "At least one organization operation is required", [
        "operations",
      ]),
    );
  }
  userErrors.push(...operations.flatMap(validateOperation));
  return { operations, userErrors };
}

function organizationOperationSemanticContent(operation: OrganizationUpdateOperation) {
  switch (operation.type) {
    case "roleCreate":
    case "roleUpdate":
    case "roleDelete":
      return { type: operation.type, command: operation.command };
    case "fields":
      return {
        type: operation.type,
        name: operation.command.name,
        displayName: operation.command.displayName,
        logoId: operation.command.logoId,
      };
    case "ownership":
      return { type: operation.type, proposalId: operation.command.proposalId };
    case "memberInvite":
      return {
        type: operation.type,
        email: operation.command.email,
        roles: operation.command.roles,
      };
    case "memberRemove":
      return { type: operation.type, userId: operation.command.userId };
    case "memberAccessGrant":
    case "memberRoleChange":
      return {
        type: operation.type,
        userId: operation.command.userId,
        domain: operation.command.domain,
        role: operation.command.role,
      };
    case "memberAccessRemove":
      return {
        type: operation.type,
        userId: operation.command.userId,
        domain: operation.command.domain,
      };
  }
}
