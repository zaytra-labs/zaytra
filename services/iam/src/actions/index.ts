import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import {
  auditCaller,
  securityTransactionStatus,
} from "../infrastructure/audit/securityTransaction.js";
import {
  authorize as authorizeOperator,
  operatorProfile,
} from "../repositories/user/operatorAccess.js";
import { installedPolicy, instanceNotice } from "@zaytra/service-config/platform";
import { installSettings, acceptNotice } from "../repositories/organization/instance.js";
import { admission } from "../repositories/lifecycle/admission.js";
import {
  allowedHoldCaller,
  contactReader,
  billingCaller,
  holdAuthority,
} from "../services/lifecycle/holdAuthority.js";
import {
  clearHold,
  setHold,
  operatorSetHold,
  operatorClearHold,
  stateQuery,
} from "../services/lifecycle/contracts.js";
import { submitLifecycle } from "../services/lifecycle/commands.js";
import { authorizeRecovery, recoveryRequest } from "../services/lifecycle/paymentRecovery.js";
import { ownerContact } from "../repositories/lifecycle/billing.js";
import { organizationStates } from "../repositories/lifecycle/states.js";
import { report } from "../repositories/organization/capacity.js";
import { resolveOperatorContext } from "../services/OperatorContext.js";
import { ACCOUNT_SCOPES } from "../auth/applicationOAuthPolicy.js";
import { Injectable } from "@nestjs/common";
import { KernelError } from "@zaytra/service-runtime";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import {
  BrokerActions,
  InjectBroker,
  ServiceBroker,
  Action,
  ZodSchema,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { AuthProvider } from "../kernel/Authorizable.js";
import { runWithContext, type ServiceContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";
import type { ApplicationAuthAdminAuditReasonCategory } from "../services/ApplicationAuthAdminAuditPort.js";
import { GetCurrentUserScript } from "../scripts/user/GetCurrentUserScript.js";
import { AuthorizeScript } from "../scripts/organization/AuthorizeScript.js";
import { BatchAuthorizeScript } from "../scripts/organization/BatchAuthorizeScript.js";
import { IAM_SERVICE_LINKED_RESOURCE_KIND } from "../service-linked/resources.js";
import type {
  ApplicationUserDeleteInput,
  ApplicationUserDeleteResult,
} from "../workflows/application-user-delete/ApplicationUserDeleteWorkflow.js";
import { IAM_AGGREGATE_MUTATIONS_QUEUE } from "../workflows/iamAggregateMutationQueue.js";
import {
  createApplicationResource,
  normalizeApplicationAuthOrigin,
} from "../auth/applicationAuthConfiguration.js";
import {
  getCurrentUserInputSchema,
  type GetCurrentUserParams,
} from "../scripts/user/dto/GetCurrentUserDto.js";
import {
  authorizeInputSchema,
  type AuthorizeParams,
  type AuthorizeResult,
} from "../scripts/organization/dto/AuthorizeDto.js";
import {
  protectedResourceAuthorizeInputSchema,
  type ProtectedResourceAuthorizeParams,
  type ProtectedResourceAuthorizeResult,
} from "../scripts/organization/dto/ProtectedResourceAuthorizeDto.js";
import { parseAdminGrant, ServiceLinkedResourceAuthorizationError } from "@zaytra/rbac";
import {
  batchAuthorizeInputSchema,
  type BatchAuthorizeParams,
  type BatchAuthorizeResult,
} from "../scripts/organization/dto/BatchAuthorizeDto.js";
import type { IAM } from "@zaytra/broker-contracts";
const workflowSession = z.object({
  subject: z.string().min(1).max(512),
  sessionId: z.string().min(1),
  mode: z.literal("TENANT"),
  admittedAt: z.number().int().positive(),
  grant: z.unknown().transform((value, ctx) => {
    try {
      return parseAdminGrant(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid workflow grant" });
      return z.NEVER;
    }
  }),
});
const workflowScope = z
  .object({
    kind: z.literal("organization"),
    instanceId: z.string().min(1),
    organizationId: z.string().uuid(),
    projectId: z.string().uuid().optional(),
    effect: z.literal(true).optional(),
    scheduledFor: z.iso.datetime().optional(),
  })
  .strict();
const workflowCheck = z
  .object({
    instanceId: z.string().min(1),
    authorization: z.discriminatedUnion("kind", [
      workflowSession.extend({ kind: z.literal("account") }).strict(),
      workflowSession
        .extend({
          kind: z.literal("operator"),
          mode: z.literal("OPERATOR"),
          roleEpoch: z.number().int().positive(),
        })
        .strict(),
      workflowSession
        .extend({
          kind: z.literal("tenant"),
          organizationId: z.string().uuid(),
          projectId: z.string().uuid().optional(),
        })
        .strict(),
    ]),
    checkMembership: z.boolean(),
  })
  .strict();

const deliveryBinding = z
  .object({
    reference: z.string().uuid(),
    realmId: z.string().uuid(),
    applicationId: z.string().uuid(),
    projectId: z.string().uuid(),
    organizationId: z.string().uuid(),
    deliveryId: z.string().uuid(),
    notificationKey: z.string().max(80),
    recipient: z.string().min(1).max(320),
    channel: z.enum(["SMS", "EMAIL"]),
    purpose: z.enum(["verify", "change", "recovery", "email_otp", "phone_otp"]),
    expiresAt: z.iso.datetime(),
  })
  .strict();
const sealRequest = deliveryBinding.extend({
  installationId: z.string().uuid(),
  publicKey: z
    .object({
      kty: z.literal("EC"),
      crv: z.literal("P-256"),
      x: z.string().base64url().length(43),
      y: z.string().base64url().length(43),
    })
    .strict(),
});
const finishRequest = z
  .object({
    reference: z.string().uuid(),
    projectId: z.string().uuid(),
    deliveryId: z.string().uuid().optional(),
    delivered: z.boolean(),
  })
  .strict();

function requireDeliveryService(context: BrokerCallContext, service: "apps" | "notifications") {
  if (context.caller.kind !== "action" || context.caller.service !== service || context.app) {
    throw new Error("Authentication delivery access denied");
  }
}

const applicationNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);

const linkedOwnerInputSchema = z
  .object({
    linkedOwnerType: z.string().trim().min(1).max(64),
    linkedOwnerId: z.string().uuid("Invalid linked owner ID"),
  })
  .strict();

const applicationAuthBootstrapInputSchema = z
  .object({
    origin: z.string().url().max(2048),
    redirectUri: z.string().url().max(2048),
    accountScopes: z
      .array(z.enum(ACCOUNT_SCOPES))
      .max(ACCOUNT_SCOPES.length)
      .refine((values) => values.length === new Set(values).size)
      .optional(),
    defaultLocale: z.literal("en"),
    emailVerificationRequired: z.boolean(),
  })
  .strict()
  .superRefine((value, ctx) => {
    let normalizedOrigin: string;
    try {
      normalizedOrigin = normalizeApplicationAuthOrigin(value.origin, {
        allowInsecureLocalhost: true,
      });
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["origin"],
        message: "Application trusted origin must use HTTPS or loopback HTTP",
      });
      return;
    }
    if (normalizedOrigin !== value.origin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["origin"],
        message: "Application trusted origin must be canonical",
      });
    }
    const origin = new URL(normalizedOrigin);
    const uri = new URL(value.redirectUri);
    if (uri.origin !== origin.origin || uri.username || uri.password || uri.hash) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["redirectUri"],
        message: "Application OAuth URI must be an exact URL on the application trusted origin",
      });
    }
  });

const createApplicationInputSchema = z
  .object({
    applicationId: z.string().uuid("Invalid application ID"),
    userId: z.string().min(1, "User ID is required"),
    organizationId: z.string().uuid("Invalid organization ID"),
    name: applicationNameSchema,
    displayName: z.string().trim().min(1).max(256),
    description: z.string().trim().max(4000).optional(),
    applicationAuth: applicationAuthBootstrapInputSchema.optional(),
    managementMode: z.enum(["organization", "service"]),
    linkedOwner: linkedOwnerInputSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.managementMode === "service" && !value.linkedOwner) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["linkedOwner"],
        message: "Linked owner is required for service-linked application",
      });
    }
    if (value.managementMode === "organization" && value.linkedOwner) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["linkedOwner"],
        message: "Linked owner is not allowed for admin-managed application",
      });
    }
    if (value.applicationAuth && value.managementMode !== "service") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["applicationAuth"],
        message: "Application auth bootstrap is allowed only for service-linked applications",
      });
    }
  });

const allocateApplicationIdInputSchema = z.object({}).strict();

const deleteServiceLinkedApplicationInputSchema = z
  .object({
    applicationId: z.string().uuid("Invalid application ID"),
    organizationId: z.string().uuid("Invalid organization ID"),
    linkedOwner: linkedOwnerInputSchema,
  })
  .strict();

const getServiceLinkedApplicationAuthSettingsInputSchema = z
  .object({
    applicationId: z.string().uuid("Invalid application ID"),
    organizationId: z.string().uuid("Invalid organization ID"),
    linkedOwner: linkedOwnerInputSchema,
  })
  .strict();

const linkedProvider = z.enum(["google", "facebook"]);
const providerCredentials = {
  clientId: z.string().trim().min(1).max(2048),
  clientSecret: z.string().min(1).max(8192),
};
const providerScopes = z.array(z.string().trim().min(1).max(256)).max(32);
const updateServiceLinkedApplicationAuthProviderInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema
    .extend({
      userId: z.string().trim().min(1).max(128),
      operation: z.discriminatedUnion("action", [
        z
          .object({
            action: z.literal("configure"),
            provider: linkedProvider,
            ...providerCredentials,
            scopes: providerScopes,
          })
          .strict(),
        z
          .object({
            action: z.literal("update"),
            provider: linkedProvider,
            enabled: z.boolean().optional(),
            scopes: providerScopes.optional(),
          })
          .strict(),
        z
          .object({
            action: z.literal("rotate_credentials"),
            provider: linkedProvider,
            ...providerCredentials,
          })
          .strict(),
        z.object({ action: z.literal("delete_credentials"), provider: linkedProvider }).strict(),
      ]),
    })
    .strict();

const updateServiceLinkedApplicationAuthSettingsInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema
    .extend({
      userId: z.string().trim().min(1).max(128),
      enabledMethods: z.array(z.enum(["password", "email_otp", "phone_otp"])).max(3),
    })
    .strict()
    .superRefine((value, context) => {
      if (new Set(value.enabledMethods).size !== value.enabledMethods.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["enabledMethods"],
          message: "Authentication methods must be unique",
        });
      }
    });

const validateServiceLinkedApplicationTokenInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema
    .extend({
      token: z.string().min(1).max(16_384),
    })
    .strict();

const getServiceLinkedApplicationWebClientInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema;

const rotateServiceLinkedApplicationClientSecretInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema
    .extend({
      userId: z.string().trim().min(1).max(128),
      revokePrevious: z.boolean().optional(),
    })
    .strict();

const getServiceLinkedApplicationUserInputSchema =
  getServiceLinkedApplicationAuthSettingsInputSchema
    .extend({
      userId: z.string().trim().min(1).max(128),
    })
    .strict();

const deleteServiceLinkedApplicationUserInputSchema = getServiceLinkedApplicationUserInputSchema
  .extend({ requestId: z.string().uuid("Invalid privacy request ID") })
  .strict();

type AllocateApplicationIdParams = z.infer<typeof allocateApplicationIdInputSchema>;
type AllocateApplicationIdResult = {
  success: boolean;
  applicationId?: string;
  error?: string;
};
type CreateApplicationParams = z.infer<typeof createApplicationInputSchema>;
type CreateApplicationResult = {
  success: boolean;
  applicationId?: string;
  error?: string;
};
type DeleteServiceLinkedApplicationParams = z.infer<
  typeof deleteServiceLinkedApplicationInputSchema
>;
type DeleteServiceLinkedApplicationResult = {
  success: boolean;
  error?: string;
};
type GetServiceLinkedApplicationAuthSettingsParams = z.infer<
  typeof getServiceLinkedApplicationAuthSettingsInputSchema
>;
type UpdateServiceLinkedApplicationAuthSettingsParams = z.infer<
  typeof updateServiceLinkedApplicationAuthSettingsInputSchema
>;
type ServiceLinkedApplicationAuthSettings = {
  realmEnabled: boolean;
  registrationMode: "open" | "disabled";
  revision: number;
  methods: Array<{
    method: "password" | "email_otp" | "phone_otp";
    enabled: boolean;
    configured: boolean;
  }>;
  providers: Array<{
    provider: "google" | "facebook";
    enabled: boolean;
    configured: boolean;
  }>;
};
type ServiceLinkedApplicationAuthSettingsResult = {
  success: boolean;
  settings?: ServiceLinkedApplicationAuthSettings;
  error?: string;
  errorCode?: string;
};
type GetServiceLinkedApplicationWebClientParams = z.infer<
  typeof getServiceLinkedApplicationWebClientInputSchema
>;
type GetServiceLinkedApplicationWebClientResult = IAM.GetServiceLinkedApplicationWebClientResult;
type RotateServiceLinkedApplicationClientSecretParams = z.infer<
  typeof rotateServiceLinkedApplicationClientSecretInputSchema
>;
type RotateServiceLinkedApplicationClientSecretResult =
  IAM.RotateServiceLinkedApplicationClientSecretResult;
type ValidateServiceLinkedApplicationTokenParams = z.infer<
  typeof validateServiceLinkedApplicationTokenInputSchema
>;
type ValidateServiceLinkedApplicationTokenResult = IAM.ValidateServiceLinkedApplicationTokenResult;
class InactiveLinkedApplication extends Error {}
type GetServiceLinkedApplicationUserParams = z.infer<
  typeof getServiceLinkedApplicationUserInputSchema
>;
type GetServiceLinkedApplicationUserResult =
  | {
      found: true;
      user: {
        id: string;
        status: "active" | "blocked";
        email: string | null;
        emailVerified: boolean;
        phoneNumber: string | null;
        phoneNumberVerified: boolean;
        firstName: string | null;
        lastName: string | null;
      };
    }
  | {
      found: false;
    };
type DeleteServiceLinkedApplicationUserParams = z.infer<
  typeof deleteServiceLinkedApplicationUserInputSchema
>;
type DeleteServiceLinkedApplicationUserResult = {
  success: boolean;
  deleted: boolean;
  error?: string;
  errorCode?: string;
};

/**
 * IAM broker actions registered with @Action decorator.
 * Each method decorated with @Action is automatically registered
 * as a broker action when the module initializes.
 */
const recoveryReference = z.strictObject({
  organizationId: z.string().uuid(),
  actorId: z.string().min(1),
  commandId: z.string().min(1),
  inputHash: z.string().min(1),
});

@Injectable()
export class IamBrokerActions extends BrokerActions {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  @Action("securityTransactionStatus", { readOnly: true, allowCaller: auditCaller })
  async securityTransactionStatus(input: unknown, ctx: BrokerCallContext) {
    return securityTransactionStatus(this.kernel.db, this.kernel.workflow.instanceId, input, ctx);
  }

  @Action("setHold", { allowCaller: allowedHoldCaller })
  async setHold(input: unknown, ctx: BrokerCallContext) {
    const actor = holdAuthority(ctx, "setHold", input);
    const { commandKey, ...fields } = (actor.kind === "operator" ? operatorSetHold : setHold).parse(
      input,
    );
    return submitLifecycle(this.kernel, actor, { kind: "setHold", ...fields }, commandKey);
  }

  @Action("clearHold", { allowCaller: allowedHoldCaller })
  async clearHold(input: unknown, ctx: BrokerCallContext) {
    const actor = holdAuthority(ctx, "clearHold", input);
    const { commandKey, ...fields } = (
      actor.kind === "operator" ? operatorClearHold : clearHold
    ).parse(input);
    return submitLifecycle(this.kernel, actor, { kind: "clearHold", ...fields }, commandKey);
  }

  @Action("authorizeBillingRecovery", { readOnly: true, allowCaller: billingCaller })
  async authorizeBillingRecovery(input: unknown, ctx: BrokerCallContext) {
    if (!billingCaller(ctx)) {
      throw Error("FORBIDDEN");
    }
    return authorizeRecovery(
      this.kernel,
      process.env.ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN ?? "",
      ctx.caller.service,
      recoveryRequest.parse(input),
    );
  }

  @Action("getOrganizationOwnerContact", { readOnly: true, allowCaller: contactReader })
  async getOrganizationOwnerContact(input: unknown, ctx: BrokerCallContext) {
    if (!contactReader(ctx)) {
      throw Error("FORBIDDEN");
    }
    const { organizationId, ownerUserId } = z
      .strictObject({
        organizationId: z.uuid(),
        ownerUserId: z.string().min(1).max(512),
      })
      .parse(input);
    return ownerContact(
      this.kernel.repository.txManager.getConnection(),
      organizationId,
      ownerUserId,
    );
  }

  @Action("listOrganizationStates", { readOnly: true, allowCaller: billingCaller })
  async listOrganizationStates(input: unknown, ctx: BrokerCallContext) {
    if (!billingCaller(ctx)) {
      throw Error("FORBIDDEN");
    }
    return organizationStates(
      this.kernel.repository.txManager.getConnection(),
      stateQuery.parse(input === undefined ? {} : input),
    );
  }

  @Action("entitlementTarget", { readOnly: true })
  async entitlementTarget(input: unknown, ctx: BrokerCallContext) {
    if (ctx.app || ctx.caller.kind !== "action" || ctx.caller.service !== "operations") {
      throw Error("FORBIDDEN");
    }
    const { target, projectIds } = z
      .strictObject({ target: z.uuid(), projectIds: z.array(z.uuid()).default([]) })
      .parse(input);
    return this.kernel.repository.project.entitlementTarget(target, projectIds);
  }
  @Action("installPolicy")
  async installPolicy(input: import("@zaytra/service-config").Snapshot, ctx: BrokerCallContext) {
    if (
      ctx.app ||
      ctx.caller.kind !== "action" ||
      ctx.caller.service !== "operations" ||
      !["instance", "organization"].includes(input.scope)
    ) {
      throw Error("FORBIDDEN");
    }
    const tx = this.kernel.repository.txManager;
    return tx.run(() => report(tx.getConnection(), input, this.kernel.workflow.instanceId));
  }
  private operationsCaller(ctx: BrokerCallContext, instance: string) {
    if (
      ctx.app ||
      ctx.adminContext ||
      ctx.caller.kind !== "action" ||
      ctx.caller.service !== "operations" ||
      instance !== this.kernel.workflow.instanceId
    ) {
      throw Error("FORBIDDEN");
    }
  }

  @Action("installInstanceSettings")
  @ZodSchema(installedPolicy)
  installInstanceSettings(input: z.infer<typeof installedPolicy>, ctx: BrokerCallContext) {
    this.operationsCaller(ctx, input.instance);
    const tx = this.kernel.repository.txManager;
    return tx.run(() =>
      installSettings(tx.getConnection(), input, this.kernel.platformEmailVerification.available),
    );
  }

  @Action("deliverInstanceNotice")
  @ZodSchema(instanceNotice)
  deliverInstanceNotice(input: z.infer<typeof instanceNotice>, ctx: BrokerCallContext) {
    this.operationsCaller(ctx, input.instance);
    const tx = this.kernel.repository.txManager;
    return tx.run(() => acceptNotice(tx.getConnection(), input));
  }

  @Action("checkOperationsOperator", { readOnly: true })
  async checkOperator(
    input: { operator: import("@zaytra/request-context").OperatorContext; capability: string },
    ctx: BrokerCallContext,
  ) {
    if (
      ctx.app ||
      ctx.caller.kind !== "action" ||
      ctx.adminContext ||
      ctx.eventHandler ||
      (ctx.caller.service !== "operations" &&
        !(
          ctx.caller.service === "workflow-control" &&
          ["health:read", "workflows:disclose"].includes(input.capability)
        )) ||
      input.operator.kind !== "operator" ||
      input.operator.service !== "operations" ||
      input.operator.instanceId !== this.kernel.workflow.instanceId
    ) {
      return false;
    }
    const tx = this.kernel.repository.txManager;
    return tx.run(async () => {
      const db = tx.getConnection();
      try {
        await authorizeOperator(db, input.operator, input.capability);
      } catch (error) {
        if (error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED") {
          return false;
        }
        throw error;
      }
      const live = await operatorProfile(db, input.operator.subject);
      return live?.role === input.operator.role && live.epoch === input.operator.roleEpoch;
    });
  }
  @Action("bindAuthDelivery")
  @ZodSchema(deliveryBinding)
  async bindAuthDelivery(input: z.infer<typeof deliveryBinding>, context: BrokerCallContext) {
    requireDeliveryService(context, "notifications");
    return { accepted: await this.kernel.authDelivery.bind(input) };
  }

  @Action("sealAuthDelivery")
  @ZodSchema(sealRequest)
  async sealAuthDelivery(input: z.infer<typeof sealRequest>, context: BrokerCallContext) {
    requireDeliveryService(context, "apps");
    return { sealed: await this.kernel.authDelivery.seal(input) };
  }

  @Action("finishAuthDelivery")
  @ZodSchema(finishRequest)
  async finishAuthDelivery(input: z.infer<typeof finishRequest>, context: BrokerCallContext) {
    requireDeliveryService(context, "notifications");
    await this.kernel.authDelivery.finish(input);
    return { completed: true };
  }

  /** Original command references only. This action never accepts mutation arguments. */
  @Action("recoverOrganizationUpdate")
  @ZodSchema(recoveryReference)
  async recoverOrganizationUpdate(
    key: z.infer<typeof recoveryReference>,
    context: BrokerCallContext,
  ) {
    if (
      context.caller.kind !== "action" ||
      context.caller.service !== "iam" ||
      context.adminContext
    ) {
      throw new Error("IAM_RECOVERY_CALLER_FORBIDDEN");
    }
    const repo = this.kernel.repository.organizationUpdateResult;
    const { organizationId, commandId } = key;
    const matches = (
      binding: Omit<typeof key, "organizationId"> & {
        instanceId: string;
        organizationId?: string;
        projectId?: string;
        resourceId: string;
      },
    ) =>
      binding.instanceId === this.kernel.workflow.instanceId &&
      binding.projectId === undefined &&
      binding.resourceId === organizationId &&
      binding.organizationId === organizationId &&
      binding.actorId === key.actorId &&
      binding.commandId === commandId &&
      binding.inputHash === key.inputHash;
    const binding = await this.broker
      .getWorkflowRegistry()
      .acceptedCommand(
        "iam.organizationUpdate",
        commandId,
        context.caller.service,
        async (candidate) => matches(candidate) && repo.hasRecoveryEvidence(key),
      );
    if (!matches(binding)) {
      throw new Error("IAM_RECOVERY_BINDING_MISMATCH");
    }
    const row = await repo.find(key);
    if (row?.status === "conflict" || (!row && !(await repo.hasPreparation(key)))) {
      throw new Error("IAM_RECOVERY_EVIDENCE_MISSING");
    }
    if (row?.status === "completed") {
      return row.outcome;
    }
    await this.broker.runWorkflow(
      "iam.organizationUpdate",
      { organizationId, recovery: key, publicationContext: binding.execution },
      {
        source: "content",
        organizationId,
        operation: "recoverOrganizationUpdate",
        resourceId: commandId,
        content: key,
        onFailed: "restart",
      },
      {
        workflowContext: { scope: { kind: "organization", organizationId } },
        queueName: "aggregate_mutations",
        enqueueOptions: { queuePartitionKey: organizationId + ":organization:" + organizationId },
      },
    );
    const completed = await repo.find(key);
    if (completed?.status !== "completed") {
      throw new Error("IAM_RECOVERY_INCOMPLETE");
    }
    return completed.outcome;
  }

  private async createUserContext(
    userId: string,
    brokerCallContext?: BrokerCallContext,
  ): Promise<ServiceContext> {
    return {
      requestId: `broker-${Date.now()}`,
      kernel: this.kernel,
      // @ts-expect-error
      currentUser: {
        id: userId,
        data: null,
        // sessionId: params.sessionId, TODO: add sessionId
      },
      loaders: new Loader(this.kernel.repository),
      requestHeaders: {},
      brokerCallContext,
    };
  }

  /**
   * Action: getCurrentUser - validates token and returns user info
   */
  @Action("getCurrentUser")
  @ZodSchema(getCurrentUserInputSchema)
  async getCurrentUser(params: GetCurrentUserParams): Promise<{
    user: { id: string; name: string; email?: string } | null;
    userErrors: Array<{ code: string | null; message: string; field: string[] | null }>;
  }> {
    const result = await this.kernel.runScript(GetCurrentUserScript, {
      accessToken: params.accessToken,
    });

    return {
      user: result.user
        ? {
            id: result.user.id,
            name: result.user.name,
            email: result.user.email,
          }
        : null,
      userErrors: result.userErrors,
    };
  }

  @Action("auditProjectIds", { readOnly: true })
  @ZodSchema(z.strictObject({ organizationId: z.uuid(), ids: z.array(z.uuid()).max(500) }))
  async auditProjectIds(
    input: { organizationId: string; ids: string[] },
    context: BrokerCallContext,
  ) {
    if (context.caller.kind !== "action" || context.caller.service !== "audit" || context.app) {
      throw new Error("Audit service required");
    }
    return {
      ids: await this.kernel.repository.project.auditProjectIds(input.organizationId, input.ids),
    };
  }

  @Action("mediaProjectOrganization", { readOnly: true })
  @ZodSchema(z.strictObject({ projectId: z.uuid() }))
  async mediaProjectOrganization({ projectId }: { projectId: string }, context: BrokerCallContext) {
    if (context.caller.kind !== "action" || context.caller.service !== "media" || context.app) {
      throw new Error("Media service required");
    }
    return {
      organizationId: await this.kernel.repository.project.mediaProjectOrganization(projectId),
    };
  }

  @Action("getProjectByName", { readOnly: true })
  @ZodSchema(z.object({ name: z.string().min(3).max(63) }))
  async getProjectByName({ name }: IAM.GetProjectByNameParams): Promise<IAM.ProjectLookupResult> {
    return {
      project: await this.kernel.repository.project.findByName(name),
    };
  }

  @Action("getProjectById", { readOnly: true })
  @ZodSchema(
    z.object({
      id: z.string().uuid(),
      organizationId: z.string().uuid(),
      activeOnly: z.boolean().optional(),
      notificationPurpose: z.enum(["realmSender", "continuation"]).optional(),
    }),
  )
  async getProjectById(
    input: IAM.GetProjectByIdParams & { notificationPurpose?: "realmSender" | "continuation" },
    context: BrokerCallContext,
  ): Promise<IAM.ProjectLookupResult> {
    if (input.notificationPurpose) {
      requireDeliveryService(context, "notifications");
      return {
        project: await this.kernel.repository.project.findIdentityById(
          { ...input, activeOnly: true },
          input.notificationPurpose,
        ),
      };
    }
    return { project: await this.kernel.repository.project.findIdentityById(input) };
  }

  @Action("resolveOperatorContext")
  @ZodSchema(z.strictObject({ token: z.string().max(12000), requestHash: z.string().length(64) }))
  async resolveOperatorContext(
    input: { token: string; requestHash: string },
    context: BrokerCallContext,
  ) {
    if (
      context.caller.kind !== "action" ||
      context.app ||
      context.eventHandler ||
      context.adminContext
    ) {
      return null;
    }
    const key = process.env.OPS_GATEWAY_TOKEN;
    if (!key || key.length < 32) {
      return null;
    }
    return resolveOperatorContext(this.kernel, key, context.caller.service, input);
  }

  @Action("isProjectPurged", {
    readOnly: true,
    allowCaller: (ctx) =>
      ctx.caller.kind === "action" &&
      ctx.caller.service === "apps" &&
      !ctx.app &&
      !ctx.adminContext &&
      !ctx.eventHandler,
  })
  @ZodSchema(z.strictObject({ organizationId: z.uuid(), projectId: z.uuid() }))
  async isProjectPurged(input: { organizationId: string; projectId: string }) {
    return this.kernel.repository.project.isPurged(input.organizationId, input.projectId);
  }

  @Action("verifyWorkflowScope", { readOnly: true })
  @ZodSchema(workflowScope)
  async verifyWorkflowScope(
    { instanceId, organizationId, projectId, effect, scheduledFor }: z.infer<typeof workflowScope>,
    context: BrokerCallContext,
  ) {
    if (
      context.caller.kind !== "action" ||
      context.app ||
      instanceId !== this.kernel.workflow.instanceId
    ) {
      return { status: "denied" };
    }
    try {
      if (!effect) {
        return {
          status: await admission(this.kernel.repository.txManager.getConnection(), {
            organizationId,
            projectId,
            scheduledFor,
          }),
        };
      }
      return {
        status: (await this.kernel.repository.project.ownsWorkflowScope(organizationId, projectId))
          ? "allowed"
          : "denied",
      };
    } catch {
      return { status: "unavailable" };
    }
  }

  /** Session liveness and tenant selection only. Operation permissions remain with Casbin. */
  @Action("verifyWorkflowAuthorization", { readOnly: true })
  @ZodSchema(workflowCheck)
  async verifyWorkflowAuthorization(
    { instanceId, authorization: auth, checkMembership }: z.infer<typeof workflowCheck>,
    context: BrokerCallContext,
  ) {
    if (
      context.caller.kind !== "action" ||
      context.app ||
      instanceId !== this.kernel.workflow.instanceId
    ) {
      return { status: "denied" };
    }
    try {
      if (auth.kind === "operator" && (context.caller.service !== "iam" || context.eventHandler)) {
        return { status: "denied" };
      }
      if (!(await this.kernel.applicationTokenValidation.verifyWorkflowGrant(auth))) {
        return { status: "denied" };
      }
      if (auth.kind === "tenant" && checkMembership) {
        const { organizationId, projectId, subject } = auth;
        const status = await admission(this.kernel.repository.txManager.getConnection(), {
          organizationId,
          projectId,
          subject,
        });
        if (status !== "allowed") {
          return { status };
        }
        const state = await this.kernel.repository.authorization.readCurrent({
          tenant: { kind: "organizationId", organizationId },
          pairs: [{ userId: subject, domain: projectId ? "project:" + projectId : "org" }],
        });
        if (state.kind !== "ready" || state.snapshot.organizationId !== organizationId) {
          return { status: "denied" };
        }
        const actor = state.snapshot.subjects.find((row) => row.userId === subject);
        if (
          !actor?.membership ||
          (projectId &&
            !state.snapshot.projects.some(
              (row) => row.id === projectId && row.organizationId === organizationId,
            ))
        ) {
          return { status: "denied" };
        }
      }
      return { status: "allowed" };
    } catch {
      return { status: "unavailable" };
    }
  }

  @Action("authorize")
  @ZodSchema(authorizeInputSchema)
  async authorize(params: AuthorizeParams): Promise<AuthorizeResult> {
    return this.kernel.runScript(AuthorizeScript, {
      subject: params.subject,
      organizationId: params.organizationId,
      organizationName: params.organizationName,
      domain: params.domain ?? "org",
      resource: params.resource,
      action: params.action,
    });
  }

  /** Check service-linked mutability independently from user RBAC. */
  @Action("authorizeProtectedResource")
  @ZodSchema(protectedResourceAuthorizeInputSchema)
  async authorizeProtectedResource(
    params: ProtectedResourceAuthorizeParams,
    brokerCallContext: BrokerCallContext,
  ): Promise<ProtectedResourceAuthorizeResult> {
    const ctx = await this.createUserContext("", brokerCallContext);
    return runWithContext(ctx, async () => {
      try {
        return {
          allowed: await new AuthProvider().authorizeProtectedResource(params),
        };
      } catch (error) {
        if (error instanceof ServiceLinkedResourceAuthorizationError) {
          return {
            allowed: false,
            deniedReason: error.message,
            deniedCode: error.code,
            serviceLinkedDetails: error.details,
          };
        }
        throw error;
      }
    });
  }

  /**
   * Action: batchAuthorize - check multiple permissions at once
   */
  @Action("batchAuthorize")
  @ZodSchema(batchAuthorizeInputSchema)
  async batchAuthorize(params: BatchAuthorizeParams): Promise<BatchAuthorizeResult> {
    return this.kernel.runScript(BatchAuthorizeScript, params);
  }

  /**
   * Action: allocateApplicationId - allocate an IAM-owned application UUID.
   */
  @Action("allocateApplicationId")
  @ZodSchema(allocateApplicationIdInputSchema)
  async allocateApplicationId(
    _params: AllocateApplicationIdParams,
  ): Promise<AllocateApplicationIdResult> {
    try {
      const applicationId =
        await this.kernel.repository.applicationAuthAdminMutation.allocateApplicationId();

      return {
        success: true,
        applicationId,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to allocate application id",
      };
    }
  }

  /**
   * Action: createApplication - create an IAM application in an organization
   * Service-linked business authorization belongs to the trusted caller; IAM
   * derives ownership exclusively from the broker call context.
   */
  @Action("createApplication", {
    allowCaller: (ctx) => ctx.caller.kind === "action" && !ctx.eventHandler,
  })
  @ZodSchema(createApplicationInputSchema)
  async createApplication(
    params: CreateApplicationParams,
    actionContext: BrokerCallContext,
  ): Promise<CreateApplicationResult> {
    const ctx = await this.createUserContext(params.userId, actionContext);

    try {
      const result = await runWithContext(ctx, () =>
        this.kernel.repository.txManager.run(async () => {
          if (params.managementMode === "service") {
            if (await this.isExistingServiceLinkedApplication(params, actionContext)) {
              await this.appendServiceLinkedApplicationCreateAudit(
                params,
                ctx.requestId,
                params.applicationId,
                actionContext.caller.service,
                "success",
                "success",
                false,
              );
              return { applicationId: params.applicationId };
            }
          }

          const result = await this.kernel.applicationAuthAdminManagement.createApplication(
            {
              organizationId: params.organizationId,
              name: params.name,
              displayName: params.displayName,
              description: params.description,
            },
            {
              id: params.userId,
              requestId: ctx.requestId,
            },
            {
              applicationId: params.applicationId,
              authorization: params.managementMode === "service" ? "trusted_boundary" : "admin",
              managementMode: params.managementMode,
              applicationAuth: params.applicationAuth,
            },
          );

          if (params.managementMode === "service") {
            if (!params.linkedOwner) {
              throw new Error("Linked owner is required");
            }
            await this.kernel.repository.serviceLinkedResource.createBinding({
              organizationId: params.organizationId,
              resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
              resourceId: result.applicationId,
              linkedService: actionContext.caller.service,
              linkedOwnerType: params.linkedOwner.linkedOwnerType,
              linkedOwnerId: params.linkedOwner.linkedOwnerId,
              createdBy: uuidOrNull(params.userId),
            });
            await this.appendServiceLinkedApplicationCreateAudit(
              params,
              ctx.requestId,
              result.applicationId,
              actionContext.caller.service,
              "success",
              "success",
            );
          }

          return result;
        }),
      );

      return {
        success: true,
        applicationId: result.applicationId,
      };
    } catch (error) {
      let effectiveError = error;
      if (params.managementMode === "service" && errorCode(error) !== "ADMIN_AUDIT_UNAVAILABLE") {
        try {
          await this.appendServiceLinkedApplicationCreateAudit(
            params,
            ctx.requestId,
            params.applicationId,
            actionContext.caller.service,
            "failure",
            serviceLinkedApplicationCreateFailureReason(error),
          );
        } catch (auditError) {
          effectiveError = auditError;
        }
      }
      return {
        success: false,
        error:
          effectiveError instanceof Error ? effectiveError.message : "Failed to create application",
      };
    }
  }

  private async appendServiceLinkedApplicationCreateAudit(
    params: CreateApplicationParams,
    requestId: string,
    applicationId: string,
    callerService: string,
    outcome: "success" | "failure",
    reasonCategory: ApplicationAuthAdminAuditReasonCategory,
    serviceLinkedBindingCreated = outcome === "success",
  ): Promise<void> {
    if (!params.linkedOwner) {
      return;
    }
    await this.kernel.applicationAuthAdminAudit.append({
      recordId: uuidv7(),
      schemaVersion: 1,
      occurredAt: fromEpochMilliseconds(Date.now()),
      category: "iam_resource_admin",
      action: "application_create",
      outcome,
      reasonCategory,
      actorType: "external_service",
      actorId: callerService,
      organizationId: params.organizationId,
      applicationId,
      targetType: "application",
      targetId: applicationId,
      requestId: requestId.trim().slice(0, 256) || "unknown",
      safeDiff: Object.freeze({
        serviceLinkedBindingCreated,
        resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
        linkedService: callerService,
        linkedOwnerType: params.linkedOwner.linkedOwnerType,
      }),
    });
  }

  private async isExistingServiceLinkedApplication(
    params: CreateApplicationParams,
    actionContext: BrokerCallContext,
  ): Promise<boolean> {
    if (!params.linkedOwner) {
      return false;
    }

    const binding = await this.kernel.repository.serviceLinkedResource.findActiveLinkedOwner({
      organizationId: params.organizationId,
      resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
      resourceId: params.applicationId,
      linkedService: actionContext.caller.service,
      linkedOwnerType: params.linkedOwner.linkedOwnerType,
      linkedOwnerId: params.linkedOwner.linkedOwnerId,
    });
    if (!binding) {
      return false;
    }

    const scope = await this.kernel.repository.applicationAuthAdminMutation.findScope(
      params.organizationId,
      params.applicationId,
    );
    return scope !== null;
  }

  @Action("getServiceLinkedApplicationAuthSettings")
  @ZodSchema(getServiceLinkedApplicationAuthSettingsInputSchema)
  async getServiceLinkedApplicationAuthSettings(
    params: GetServiceLinkedApplicationAuthSettingsParams,
    actionContext: BrokerCallContext,
  ): Promise<ServiceLinkedApplicationAuthSettingsResult> {
    try {
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      const [view] = await this.kernel.repository.applicationAuthAdminQuery.getByApplicationKeys([
        { id: params.applicationId, organizationId: params.organizationId },
      ]);
      if (!view) {
        return {
          success: false,
          error: "Application auth settings were not found",
          errorCode: "APPLICATION_NOT_FOUND",
        };
      }
      const phoneOtpConfigured =
        await this.kernel.applicationAuthAdminManagement.isPhoneOtpConfigured(params.applicationId);
      return {
        success: true,
        settings: mapServiceLinkedAuthSettings(view, phoneOtpConfigured),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to read auth settings",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  @Action("updateServiceLinkedApplicationAuthSettings")
  @ZodSchema(updateServiceLinkedApplicationAuthSettingsInputSchema)
  async updateServiceLinkedApplicationAuthSettings(
    params: UpdateServiceLinkedApplicationAuthSettingsParams,
    actionContext: BrokerCallContext,
  ): Promise<ServiceLinkedApplicationAuthSettingsResult> {
    try {
      const ctx = await this.createUserContext(params.userId, actionContext);
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      await runWithContext(ctx, () =>
        this.kernel.applicationAuthAdminManagement.replaceAuthMethods(
          {
            organizationId: params.organizationId,
            applicationId: params.applicationId,
            enabledMethods: params.enabledMethods,
          },
          {
            id: actionContext.caller.service,
            requestId: ctx.requestId,
            type: "external_service",
          },
          { authorization: "trusted_boundary" },
        ),
      );
      const [view] = await this.kernel.repository.applicationAuthAdminQuery.getByApplicationKeys([
        { id: params.applicationId, organizationId: params.organizationId },
      ]);
      if (!view) {
        throw new Error("Application auth settings were not found");
      }
      const phoneOtpConfigured =
        await this.kernel.applicationAuthAdminManagement.isPhoneOtpConfigured(params.applicationId);
      return {
        success: true,
        settings: mapServiceLinkedAuthSettings(view, phoneOtpConfigured),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to update auth settings",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  /** The owning service validates project RBAC; IAM enforces its binding and records safe audit. */
  @Action("updateServiceLinkedApplicationAuthProvider")
  @ZodSchema(updateServiceLinkedApplicationAuthProviderInputSchema)
  async updateServiceLinkedApplicationAuthProvider(
    params: IAM.UpdateServiceLinkedApplicationAuthProviderParams,
    actionContext: BrokerCallContext,
  ): Promise<IAM.ServiceLinkedApplicationAuthSettingsResult> {
    try {
      const ctx = await this.createUserContext(params.userId, actionContext);
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      await runWithContext(ctx, async () => {
        const operation = params.operation;
        const scope = {
          organizationId: params.organizationId,
          applicationId: params.applicationId,
        };
        const actor = {
          id: actionContext.caller.service,
          requestId: ctx.requestId,
          type: "external_service" as const,
        };
        const options = { authorization: "trusted_boundary" as const };
        const admin = this.kernel.applicationAuthAdminManagement;
        switch (operation.action) {
          case "configure":
            return admin.configureProvider(
              {
                ...scope,
                provider: operation.provider,
                clientId: operation.clientId,
                clientSecret: operation.clientSecret,
                scopes: operation.scopes,
              },
              actor,
              options,
            );
          case "update":
            return admin.updateProvider(
              {
                ...scope,
                provider: operation.provider,
                ...(operation.enabled !== undefined ? { enabled: operation.enabled } : {}),
                ...(operation.scopes !== undefined ? { scopes: operation.scopes } : {}),
              },
              actor,
              options,
            );
          case "rotate_credentials":
            return admin.rotateProviderCredentials(
              {
                ...scope,
                provider: operation.provider,
                clientId: operation.clientId,
                clientSecret: operation.clientSecret,
              },
              actor,
              options,
            );
          case "delete_credentials":
            return admin.deleteProviderCredentials(
              { ...scope, provider: operation.provider },
              actor,
              options,
            );
        }
      });
      return this.getServiceLinkedApplicationAuthSettings(
        {
          applicationId: params.applicationId,
          organizationId: params.organizationId,
          linkedOwner: params.linkedOwner,
        },
        actionContext,
      );
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to update auth provider",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  /**
   * Read the confidential web client of a service-linked application for the
   * owning service. Secret material is never returned by this read.
   */
  @Action("getServiceLinkedApplicationWebClient")
  @ZodSchema(getServiceLinkedApplicationWebClientInputSchema)
  async getServiceLinkedApplicationWebClient(
    params: GetServiceLinkedApplicationWebClientParams,
    actionContext: BrokerCallContext,
  ): Promise<GetServiceLinkedApplicationWebClientResult> {
    try {
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      const client = await this.kernel.applicationOAuthClientManagement.getServiceManagedWebClient({
        organizationId: params.organizationId,
        applicationId: params.applicationId,
      });
      return {
        success: true,
        client: {
          clientId: client.clientId,
          redirectUris: [...client.redirectUris],
          tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to read web client",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  /**
   * Rotate the web client secret of a service-linked application on behalf of
   * the owning service. The plaintext is returned once and is never persisted.
   */
  @Action("rotateServiceLinkedApplicationClientSecret")
  @ZodSchema(rotateServiceLinkedApplicationClientSecretInputSchema)
  async rotateServiceLinkedApplicationClientSecret(
    params: RotateServiceLinkedApplicationClientSecretParams,
    actionContext: BrokerCallContext,
  ): Promise<RotateServiceLinkedApplicationClientSecretResult> {
    try {
      const ctx = await this.createUserContext(params.userId, actionContext);
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      const result = await runWithContext(ctx, () =>
        this.kernel.applicationOAuthClientManagement.rotateServiceManagedWebClientSecret(
          {
            organizationId: params.organizationId,
            applicationId: params.applicationId,
          },
          {
            id: actionContext.caller.service,
            requestId: ctx.requestId,
            type: "external_service",
          },
          { revokePrevious: params.revokePrevious === true },
        ),
      );
      return {
        success: true,
        clientId: result.client.clientId,
        clientSecret: result.clientSecret,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to rotate client secret",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  /**
   * Validate an application user OAuth access token only for the service that
   * owns the service-linked application. The expected audience is IAM-derived.
   */
  @Action("validateServiceLinkedApplicationToken")
  @ZodSchema(validateServiceLinkedApplicationTokenInputSchema)
  async validateServiceLinkedApplicationToken(
    params: ValidateServiceLinkedApplicationTokenParams,
    actionContext: BrokerCallContext,
  ): Promise<ValidateServiceLinkedApplicationTokenResult> {
    try {
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      const current = await this.kernel.repository.applicationAuthConfiguration.findActiveRealm({
        kind: "application",
        applicationId: params.applicationId,
      });
      if (current?.realm.kind !== "application") {
        return { status: "invalid", reasonCategory: "application_inactive" };
      }
      const result = await this.kernel.applicationTokenValidation.validateAccessToken({
        token: params.token,
        realm: current.realm,
        expectedAudience: createApplicationResource(params.applicationId),
      });
      if (result.status !== "active") {
        return result;
      }
      return { status: "active", userId: result.userId, sessionId: result.sessionId };
    } catch (error) {
      return error instanceof InactiveLinkedApplication
        ? { status: "invalid", reasonCategory: "application_inactive" }
        : { status: "unavailable" };
    }
  }

  /**
   * Hydrate the minimal application-user identity projection for the service
   * that owns the service-linked application.
   */
  @Action("getServiceLinkedApplicationUser")
  @ZodSchema(getServiceLinkedApplicationUserInputSchema)
  async getServiceLinkedApplicationUser(
    params: GetServiceLinkedApplicationUserParams,
    actionContext: BrokerCallContext,
  ): Promise<GetServiceLinkedApplicationUserResult> {
    await this.assertServiceLinkedApplicationOwner(params, actionContext);
    if (!(await this.kernel.repository.organization.findById(params.organizationId))) {
      return { found: false };
    }
    const user = await this.kernel.repository.applicationUser
      .forApplication(params.applicationId)
      .find(params.userId);
    if (!user) {
      return { found: false };
    }

    return {
      found: true,
      user: {
        id: user.id,
        status: user.status,
        email: user.syntheticEmail ? null : user.email,
        emailVerified: user.syntheticEmail ? false : user.emailVerified,
        phoneNumber: user.phoneNumber,
        phoneNumberVerified: user.phoneNumberVerified,
        firstName: user.firstName,
        lastName: user.lastName,
      },
    };
  }

  @Action("deleteServiceLinkedApplicationUser", {
    allowCaller: (ctx) => ctx.caller.kind === "action" && !ctx.eventHandler,
  })
  @ZodSchema(deleteServiceLinkedApplicationUserInputSchema)
  async deleteServiceLinkedApplicationUser(
    params: DeleteServiceLinkedApplicationUserParams,
    actionContext: BrokerCallContext,
  ): Promise<DeleteServiceLinkedApplicationUserResult> {
    try {
      await this.assertServiceLinkedApplicationOwner(params, actionContext);
      const { applicationId, organizationId, userId, requestId } = params;
      const command: ApplicationUserDeleteInput = {
        applicationId,
        organizationId,
        userId,
        requestId,
        requestedBy: actionContext.caller.service,
      };
      const { deleted } = await this.broker.runWorkflow<
        ApplicationUserDeleteResult,
        ApplicationUserDeleteInput
      >(
        "iam.applicationUserDelete",
        command,
        {
          source: "content",
          organizationId,
          operation: "applicationUserDelete",
          resourceId: requestId,
          content: command,
          onFailed: "restart",
        },
        {
          workflowContext: { scope: { kind: "organization", organizationId } },
          queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: `${organizationId}:application:${applicationId}`,
          },
        },
      );
      return { success: true, deleted };
    } catch (error) {
      return {
        success: false,
        deleted: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete service-linked application user",
        errorCode: errorCode(error) ?? "INTERNAL_ERROR",
      };
    }
  }

  private async assertServiceLinkedApplicationOwner(
    params: GetServiceLinkedApplicationAuthSettingsParams,
    actionContext: BrokerCallContext,
  ): Promise<void> {
    const binding = await this.kernel.repository.serviceLinkedResource.findActiveLinkedOwner({
      organizationId: params.organizationId,
      resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
      resourceId: params.applicationId,
      linkedService: actionContext.caller.service,
      linkedOwnerType: params.linkedOwner.linkedOwnerType,
      linkedOwnerId: params.linkedOwner.linkedOwnerId,
    });
    if (!binding) {
      throw new InactiveLinkedApplication("Application is not linked to the requested owner");
    }
  }

  /**
   * Delete an application only when the trusted caller owns its active
   * service-linked binding.
   */
  @Action("deleteServiceLinkedApplication")
  @ZodSchema(deleteServiceLinkedApplicationInputSchema)
  async deleteServiceLinkedApplication(
    params: DeleteServiceLinkedApplicationParams,
    actionContext: BrokerCallContext,
  ): Promise<DeleteServiceLinkedApplicationResult> {
    try {
      await this.kernel.repository.txManager.run(async () => {
        const linkedOwner = {
          organizationId: params.organizationId,
          resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
          resourceId: params.applicationId,
          linkedService: actionContext.caller.service,
          linkedOwnerType: params.linkedOwner.linkedOwnerType,
          linkedOwnerId: params.linkedOwner.linkedOwnerId,
        };
        const binding =
          await this.kernel.repository.serviceLinkedResource.findActiveLinkedOwner(linkedOwner);

        if (!binding) {
          const applicationExists =
            await this.kernel.repository.applicationAuthAdminMutation.applicationExists({
              applicationId: params.applicationId,
              organizationId: params.organizationId,
            });
          if (!applicationExists) {
            return;
          }
          throw new InactiveLinkedApplication("Application is not linked to the requested owner");
        }

        if (!(await this.kernel.repository.project.lockOrganization(params.organizationId))) {
          throw new KernelError("Organization unavailable", "TENANT_SUSPENDED");
        }
        const bindingDeleted =
          await this.kernel.repository.serviceLinkedResource.softDeleteActiveLinkedOwner(
            linkedOwner,
          );
        if (!bindingDeleted) {
          throw new Error("Service-linked application binding could not be deleted");
        }

        const applicationDeleted =
          await this.kernel.repository.applicationAuthAdminMutation.deleteServiceLinkedApplication({
            applicationId: params.applicationId,
            organizationId: params.organizationId,
          });
        if (!applicationDeleted) {
          throw new Error("Service-linked application could not be deleted");
        }
        const managementDeleted =
          await this.kernel.repository.serviceLinkedResource.deleteManagement({
            organizationId: params.organizationId,
            resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
            resourceId: params.applicationId,
          });
        if (!managementDeleted) {
          throw new Error("Application resource management could not be deleted");
        }
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to delete application",
      };
    }
  }
}

function uuidOrNull(value: string): string | null {
  return z.string().uuid().safeParse(value).success ? value : null;
}

function serviceLinkedApplicationCreateFailureReason(
  error: unknown,
): ApplicationAuthAdminAuditReasonCategory {
  const code = errorCode(error);
  if (code === "UNAUTHENTICATED") {
    return "unauthenticated";
  }
  if (code === "FORBIDDEN") {
    return "authorization";
  }
  if (code === "DUPLICATE_VALUE" || code === "INVALID_INPUT") {
    return "invalid_input";
  }
  if (code === "ADMIN_AUDIT_UNAVAILABLE") {
    return "audit_unavailable";
  }
  const message = error instanceof Error ? error.message : "";
  if (
    message.includes("not permitted") ||
    message.includes("not allowed") ||
    message.includes("does not match broker caller")
  ) {
    return "authorization";
  }
  if (message.includes("required")) {
    return "invalid_input";
  }
  return "internal_error";
}

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function mapServiceLinkedAuthSettings(
  view: {
    configuration: {
      realmEnabled: boolean;
      registrationMode: string;
      revision: number;
      passwordSignInEnabled: boolean;
      passwordSignUpEnabled: boolean;
      passwordResetEnabled: boolean;
      emailOtpSignInEnabled: boolean;
      emailOtpSignUpEnabled: boolean;
      phoneOtpSignInEnabled: boolean;
      phoneOtpSignUpEnabled: boolean;
    };
    deliveryProfile: unknown | null;
    providers: ReadonlyArray<{
      provider: "google" | "facebook";
      enabled: boolean;
    }>;
  },
  phoneOtpConfigured: boolean,
): ServiceLinkedApplicationAuthSettings {
  const { configuration } = view;
  return {
    realmEnabled: configuration.realmEnabled,
    registrationMode: configuration.registrationMode === "open" ? "open" : "disabled",
    revision: configuration.revision,
    methods: [
      {
        method: "password",
        enabled: configuration.passwordSignInEnabled || configuration.passwordSignUpEnabled,
        configured: true,
      },
      {
        method: "email_otp",
        enabled: configuration.emailOtpSignInEnabled || configuration.emailOtpSignUpEnabled,
        configured: view.deliveryProfile !== null,
      },
      {
        method: "phone_otp",
        enabled: configuration.phoneOtpSignInEnabled || configuration.phoneOtpSignUpEnabled,
        configured: phoneOtpConfigured,
      },
    ],
    providers: (["google", "facebook"] as const).map((provider) => {
      const configured = view.providers.find((item) => item.provider === provider);
      return {
        provider,
        configured: configured !== undefined,
        enabled: configured?.enabled ?? false,
      };
    }),
  };
}
