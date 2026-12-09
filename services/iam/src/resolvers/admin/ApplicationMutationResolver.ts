import { TypeAuthorizationError, ZodResolver } from "@zaytra/graphql-resolver";
import { ServiceLinkedResourceAuthorizationError } from "@zaytra/rbac";
import { AuthorizationError, ProtectedResource } from "@zaytra/service-runtime";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { ApplicationAuthAdminManagementError } from "../../services/ApplicationAuthAdminManagementService.js";
import type { ApplicationAuthAdminAuditAction } from "../../services/ApplicationAuthAdminAuditPort.js";
import type { ApplicationAuthAdminAuditTargetType } from "../../services/ApplicationAuthAdminManagementService.js";
import { ApplicationOAuthClientManagementError } from "../../services/ApplicationOAuthClientManagementService.js";
import { ApplicationOperationType } from "../../api/graphql-admin/generated/types.js";
import type {
  ApplicationArchiveInput,
  ApplicationAuthMethodUpdateInput,
  ApplicationAuthProviderConfigureInput,
  ApplicationAuthProviderCredentialsDeleteInput,
  ApplicationAuthProviderCredentialsRotateInput,
  ApplicationAuthProviderUpdateInput,
  ApplicationAuthRealmEnabledSetInput,
  ApplicationAuthUpdateInput,
  ApplicationCreateInput,
  ApplicationMutationApplicationAuthProviderValidateArgs,
  ApplicationMutationApplicationUpdateArgs,
  ApplicationOAuthClientCreateInput,
  ApplicationOAuthClientEnabledSetInput,
  ApplicationOAuthClientSkipConsentSetInput,
  ApplicationOAuthClientUpdateInput,
  ApplicationUpdateInput,
  ApplicationUserAccountUnlinkInput,
  ApplicationUserSessionsRevokeAllInput,
  ApplicationUserStatusSetInput,
} from "../../api/graphql-admin/generated/types.js";
import {
  ApplicationArchiveInputSchema,
  ApplicationAuthMethodUpdateInputSchema,
  ApplicationAuthProviderConfigureInputSchema,
  ApplicationAuthProviderCredentialsDeleteInputSchema,
  ApplicationAuthProviderCredentialsRotateInputSchema,
  ApplicationAuthProviderUpdateInputSchema,
  ApplicationAuthProviderValidateInputSchema,
  ApplicationAuthRealmEnabledSetInputSchema,
  ApplicationAuthUpdateInputSchema,
  ApplicationCreateInputSchema,
  ApplicationOAuthClientCreateInputSchema,
  ApplicationOAuthClientEnabledSetInputSchema,
  ApplicationOAuthClientSkipConsentSetInputSchema,
  ApplicationOAuthClientUpdateInputSchema,
  ApplicationUserAccountUnlinkInputSchema,
  ApplicationUserSessionsRevokeAllInputSchema,
  ApplicationUserStatusSetInputSchema,
} from "../../api/graphql-admin/generated/schemas.js";
import { IAMType } from "./IAMType.js";
import { IAM_SERVICE_LINKED_RESOURCE_KIND } from "../../service-linked/resources.js";
import {
  IAM_AGGREGATE_MUTATIONS_QUEUE,
  type ApplicationUpdateOperation,
  type ApplicationUpdateOperationResult,
  type ApplicationUpdateWorkflowInput,
  type ApplicationUpdateWorkflowResult,
} from "../../workflows/index.js";

type UserError = {
  code: string;
  message: string;
  field: string[] | null;
};

type ApplicationScopeInput = {
  organizationId: string;
  applicationId: string;
};

type ScopedInput<T> = T & ApplicationScopeInput;
type ScopedOAuthClientInput<T> = ScopedInput<T> & { clientId: string };

const APPLICATIONS_RESOURCE = "org.applications";
const AUTH_RESOURCE = "org.application-auth";
const PROVIDERS_RESOURCE = "org.application-auth-providers";
const OAUTH_CLIENT_RESOURCE = "org.application-oauth-clients";
const USERS_RESOURCE = "org.application-users";

type ApplicationProtectedAction = "write" | "admin";
type ApplicationProtectedResource =
  | typeof APPLICATIONS_RESOURCE
  | typeof AUTH_RESOURCE
  | typeof PROVIDERS_RESOURCE
  | typeof OAUTH_CLIENT_RESOURCE
  | typeof USERS_RESOURCE;

interface GraphqlRejectionAudit {
  action: ApplicationAuthAdminAuditAction;
  targetType: ApplicationAuthAdminAuditTargetType | "oauth_client";
  input: Record<string, unknown>;
}

class ApplicationMutationGraphqlInputError extends Error {
  constructor() {
    super("Application realm global ID is invalid");
    this.name = "ApplicationMutationGraphqlInputError";
  }
}

class ApplicationMutationBoundaryAuthorizationError extends ApplicationAuthAdminManagementError {
  constructor() {
    super("Application realm operation is not permitted", "FORBIDDEN");
    this.name = "ApplicationMutationBoundaryAuthorizationError";
  }
}

/** Application realm management mutation namespace. */
export class ApplicationMutationResolver extends IAMType<Record<string, never>> {
  @ZodResolver(ApplicationCreateInputSchema())
  async applicationCreate(args: { input: ApplicationCreateInput }) {
    try {
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.createApplication(
        {
          organizationId: decodeOrganizationId(args.input.organizationId),
          name: args.input.name,
          displayName: args.input.displayName,
          description: args.input.description ?? undefined,
        },
        this.adminActor(),
      );
      this.clearApplication(result.organizationId, result.applicationId);
      return {
        application: await this.applicationResolver(result),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "application",
        error,
        rejection("application_create", "application", args.input),
      );
    }
  }

  async applicationUpdate(args: ApplicationMutationApplicationUpdateArgs) {
    let organizationId: string;
    let applicationId: string;
    try {
      organizationId = decodeOrganizationId(args.organizationId);
      applicationId = decodeApplicationId(args.applicationId);
    } catch {
      return {
        application: null,
        operationResults: [],
        userErrors: [createUserError("INVALID_ID", "Invalid application scope", null)],
      };
    }
    const mapped = mapApplicationUpdateOperations(organizationId, applicationId, args.operations);
    if (mapped.userErrors.length > 0) {
      return { application: null, operationResults: [], userErrors: mapped.userErrors };
    }
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      return {
        application: null,
        operationResults: [],
        userErrors: [createUserError("UNAUTHENTICATED", "User must be authenticated", null)],
      };
    }
    try {
      await this.assertApplicationProtectedResource({
        organizationId: args.organizationId,
        applicationId: args.applicationId,
      });
    } catch (error) {
      return {
        ...(await this.failure(
          "application",
          error,
          rejection("application_update", "application", {
            organizationId: args.organizationId,
            applicationId: args.applicationId,
          }),
        )),
        operationResults: [],
      };
    }
    const workflowInput: ApplicationUpdateWorkflowInput = {
      organizationId,
      applicationId,
      operations: mapped.operations,
      actor: { id: actorId, requestId: this.$ctx.requestId },
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        userId: actorId,
        organizationId,
        projectId: organizationId,
        locale: "en",
      },
    };
    const result = await this.$ctx.kernel
      .getServices()
      .broker.runWorkflow<ApplicationUpdateWorkflowResult, ApplicationUpdateWorkflowInput>(
        "iam.applicationUpdate",
        workflowInput,
        {
          source: "time-window",
          organizationId,
          actorId,
          resourceId: applicationId,
          operation: "applicationUpdate",
          content: { operations: workflowInput.operations },
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        {
          adminContext,
          queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: `${organizationId}:application:${applicationId}`,
          },
        },
      );
    this.clearApplication(organizationId, applicationId);
    const operationResults = await Promise.all(
      result.operationResults.map((operation) =>
        this.mapApplicationOperationResult(organizationId, applicationId, operation),
      ),
    );
    return {
      application: result.application
        ? await this.applicationResolver({ organizationId, applicationId })
        : null,
      operationResults,
      userErrors: result.userErrors,
    };
  }

  @ZodResolver(ApplicationArchiveInputSchema())
  async applicationArchive(args: { input: ApplicationArchiveInput }) {
    try {
      await this.assertApplicationAdminMutable(args.input, APPLICATIONS_RESOURCE, "admin");
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.archiveApplication(
        {
          organizationId: decodeOrganizationId(args.input.organizationId),
          applicationId: decodeApplicationId(args.input.applicationId),
        },
        this.adminActor(),
      );
      this.clearApplication(result.organizationId, result.applicationId);
      return {
        application: await this.applicationResolver(result),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "application",
        error,
        rejection("application_archive", "application", args.input),
      );
    }
  }

  @ZodResolver(ApplicationAuthUpdateInputSchema())
  async applicationAuthUpdate(args: { input: ScopedInput<ApplicationAuthUpdateInput> }) {
    try {
      await this.assertApplicationAdminMutable(args.input, AUTH_RESOURCE);
      const input = args.input;
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.updateAuth(
        {
          organizationId: decodeOrganizationId(input.organizationId),
          applicationId: decodeApplicationId(input.applicationId),
          registrationMode: enumLower(input.registrationMode),
          emailVerificationRequired: input.emailVerificationRequired ?? undefined,
          accessTokenTtlSeconds: input.accessTokenTtlSeconds ?? undefined,
          idTokenTtlSeconds: input.idTokenTtlSeconds ?? undefined,
          refreshTokenTtlSeconds: input.refreshTokenTtlSeconds ?? undefined,
          sessionTtlSeconds: input.sessionTtlSeconds ?? undefined,
          branding: input.branding
            ? {
                displayName:
                  input.branding.displayName === undefined ? undefined : input.branding.displayName,
                headline:
                  input.branding.headline === undefined ? undefined : input.branding.headline,
                logoUrl: input.branding.logoUrl === undefined ? undefined : input.branding.logoUrl,
                primaryColor:
                  input.branding.primaryColor === null
                    ? null
                    : enumLower(input.branding.primaryColor),
                backgroundColor:
                  input.branding.backgroundColor === null
                    ? null
                    : enumLower(input.branding.backgroundColor),
              }
            : undefined,
          defaultLocale: input.defaultLocale == null ? undefined : (input.defaultLocale as "en"),
          trustedOrigins: input.trustedOrigins ?? undefined,
          emailDelivery: input.emailDelivery ?? undefined,
        },
        this.adminActor(),
      );
      this.clearApplication(result.organizationId, result.applicationId);
      return {
        configuration: await this.authResolver(result),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "configuration",
        error,
        rejection("auth_configuration_update", "auth_configuration", args.input),
      );
    }
  }

  @ZodResolver(ApplicationAuthRealmEnabledSetInputSchema())
  async applicationAuthRealmEnabledSet(args: {
    input: ScopedInput<ApplicationAuthRealmEnabledSetInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, AUTH_RESOURCE, "admin");
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.setRealmEnabled(
        {
          organizationId: decodeOrganizationId(args.input.organizationId),
          applicationId: decodeApplicationId(args.input.applicationId),
          enabled: args.input.enabled,
        },
        this.adminActor(),
      );
      this.clearApplication(result.organizationId, result.applicationId);
      return {
        configuration: await this.authResolver(result),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "configuration",
        error,
        rejection("auth_realm_enabled_set", "auth_configuration", args.input),
      );
    }
  }

  @ZodResolver(ApplicationAuthMethodUpdateInputSchema())
  async applicationAuthMethodUpdate(args: {
    input: ScopedInput<ApplicationAuthMethodUpdateInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, AUTH_RESOURCE);
      const input = args.input;
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.updateAuthMethod(
        {
          organizationId: decodeOrganizationId(input.organizationId),
          applicationId: decodeApplicationId(input.applicationId),
          methodId: enumLower(String(input.methodId)) as "password" | "email_otp",
          enabledCapabilities: input.enabledCapabilities.map((capability) =>
            enumLower(capability),
          ) as ("sign_in" | "sign_up" | "password_reset")[],
        },
        this.adminActor(),
      );
      this.clearApplication(result.organizationId, result.applicationId);
      const configuration = await this.authResolver(result);
      return {
        authMethod: await configuration.authMethod({ id: result.methodId }),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "authMethod",
        error,
        rejection("auth_method_update", "auth_method", args.input),
      );
    }
  }

  @ZodResolver(ApplicationAuthProviderConfigureInputSchema())
  async applicationAuthProviderConfigure(args: {
    input: ScopedInput<ApplicationAuthProviderConfigureInput>;
  }) {
    return this.providerMutation(args.input, "configure");
  }

  @ZodResolver(ApplicationAuthProviderUpdateInputSchema())
  async applicationAuthProviderUpdate(args: {
    input: ScopedInput<ApplicationAuthProviderUpdateInput>;
  }) {
    return this.providerMutation(args.input, "update");
  }

  @ZodResolver(ApplicationAuthProviderCredentialsRotateInputSchema())
  async applicationAuthProviderCredentialsRotate(args: {
    input: ScopedInput<ApplicationAuthProviderCredentialsRotateInput>;
  }) {
    return this.providerMutation(args.input, "rotate");
  }

  @ZodResolver(ApplicationAuthProviderCredentialsDeleteInputSchema())
  async applicationAuthProviderCredentialsDelete(args: {
    input: ScopedInput<ApplicationAuthProviderCredentialsDeleteInput>;
  }) {
    return this.providerMutation(args.input, "delete");
  }

  @ZodResolver(ApplicationAuthProviderValidateInputSchema())
  async applicationAuthProviderValidate(
    args: ApplicationMutationApplicationAuthProviderValidateArgs,
  ) {
    const input = {
      organizationId: args.organizationId,
      applicationId: args.applicationId,
      ...args.input,
    };
    try {
      await this.assertApplicationAdminMutable(input, PROVIDERS_RESOURCE, "admin");
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.validateProvider(
        {
          organizationId: decodeOrganizationId(input.organizationId),
          applicationId: decodeApplicationId(input.applicationId),
          provider: enumLower(input.provider),
        },
        this.adminActor(),
      );
      return {
        validation: await this.resolvers.applicationAuthProviderValidation(result),
        userErrors: [],
      };
    } catch (error) {
      return this.failure("validation", error, rejection("provider_validate", "provider", input));
    }
  }

  @ZodResolver(ApplicationOAuthClientCreateInputSchema())
  async applicationOAuthClientCreate(args: {
    input: ScopedInput<ApplicationOAuthClientCreateInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, OAUTH_CLIENT_RESOURCE);
      const input = args.input;
      const result = await this.$ctx.kernel.applicationOAuthClientManagement.create(
        {
          organizationId: decodeOrganizationId(input.organizationId),
          applicationId: decodeApplicationId(input.applicationId),
          name: input.name,
          clientType: enumLower(input.clientType),
          environment: enumLower(input.environment),
          redirectUris: input.redirectUris,
          postLogoutRedirectUris: input.postLogoutRedirectUris ?? undefined,
          skipConsent: input.skipConsent ?? undefined,
          enableEndSession: input.enableEndSession ?? undefined,
        },
        this.adminActor(),
      );
      return {
        client: await this.resolvers.applicationOAuthClient(result.client),
        clientSecret: result.clientSecret,
        userErrors: [],
      };
    } catch (error) {
      return {
        ...(await this.failure(
          "client",
          error,
          rejection("oauth_client_create", "oauth_client", args.input),
        )),
        clientSecret: null,
      };
    }
  }

  @ZodResolver(ApplicationOAuthClientUpdateInputSchema())
  async applicationOAuthClientUpdate(args: {
    input: ScopedOAuthClientInput<ApplicationOAuthClientUpdateInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, OAUTH_CLIENT_RESOURCE);
      const input = args.input;
      const client = await this.$ctx.kernel.applicationOAuthClientManagement.update(
        {
          organizationId: decodeOrganizationId(input.organizationId),
          applicationId: decodeApplicationId(input.applicationId),
          clientId: input.clientId,
          name: input.name ?? undefined,
          environment: enumLower(input.environment),
          redirectUris: input.redirectUris ?? undefined,
          postLogoutRedirectUris: input.postLogoutRedirectUris ?? undefined,
          enableEndSession: input.enableEndSession ?? undefined,
        },
        this.adminActor(),
      );
      return {
        client: await this.resolvers.applicationOAuthClient(client),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "client",
        error,
        rejection("oauth_client_update", "oauth_client", args.input),
      );
    }
  }

  @ZodResolver(ApplicationOAuthClientEnabledSetInputSchema())
  async applicationOAuthClientEnabledSet(args: {
    input: ScopedOAuthClientInput<ApplicationOAuthClientEnabledSetInput>;
  }) {
    return this.oauthClientStateMutation(args.input, "enabled");
  }

  @ZodResolver(ApplicationOAuthClientSkipConsentSetInputSchema())
  async applicationOAuthClientSkipConsentSet(args: {
    input: ScopedOAuthClientInput<ApplicationOAuthClientSkipConsentSetInput>;
  }) {
    return this.oauthClientStateMutation(args.input, "skipConsent");
  }

  async applicationOAuthClientSecretRotate(args: {
    input: ScopedOAuthClientInput<Record<string, never>>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, OAUTH_CLIENT_RESOURCE, "admin");
      const input = decodeOAuthClientRevisionInput(args.input);
      const result = await this.$ctx.kernel.applicationOAuthClientManagement.rotateSecret(
        input,
        this.adminActor(),
      );
      return {
        client: await this.resolvers.applicationOAuthClient(result.client),
        clientSecret: result.clientSecret,
        userErrors: [],
      };
    } catch (error) {
      return {
        ...(await this.failure(
          "client",
          error,
          rejection("oauth_client_secret_rotate", "oauth_client", args.input),
        )),
        clientSecret: null,
      };
    }
  }

  async applicationOAuthClientArchive(args: {
    input: ScopedOAuthClientInput<Record<string, never>>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, OAUTH_CLIENT_RESOURCE, "admin");
      const client = await this.$ctx.kernel.applicationOAuthClientManagement.archive(
        decodeOAuthClientRevisionInput(args.input),
        this.adminActor(),
      );
      return {
        client: await this.resolvers.applicationOAuthClient(client),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "client",
        error,
        rejection("oauth_client_archive", "oauth_client", args.input),
      );
    }
  }

  @ZodResolver(ApplicationUserStatusSetInputSchema())
  async applicationUserBlock(args: { input: ScopedInput<ApplicationUserStatusSetInput> }) {
    return this.userStatusMutation(args.input, "blocked");
  }

  @ZodResolver(ApplicationUserStatusSetInputSchema())
  async applicationUserUnblock(args: { input: ScopedInput<ApplicationUserStatusSetInput> }) {
    return this.userStatusMutation(args.input, "active");
  }

  @ZodResolver(ApplicationUserSessionsRevokeAllInputSchema())
  async applicationUserSessionsRevokeAll(args: {
    input: ScopedInput<ApplicationUserSessionsRevokeAllInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, USERS_RESOURCE, "admin");
      const ids = decodeUserInput(args.input);
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.revokeAllUserSessions(
        ids,
        this.adminActor(),
      );
      this.clearApplicationUser(ids);
      return {
        user: await this.userResolver(ids),
        revokedCount: result.revokedCount,
        userErrors: [],
      };
    } catch (error) {
      return {
        ...(await this.failure(
          "user",
          error,
          rejection("application_user_sessions_revoke_all", "application_user", args.input),
        )),
        revokedCount: 0,
      };
    }
  }

  @ZodResolver(ApplicationUserAccountUnlinkInputSchema())
  async applicationUserAccountUnlink(args: {
    input: ScopedInput<ApplicationUserAccountUnlinkInput>;
  }) {
    try {
      await this.assertApplicationAdminMutable(args.input, USERS_RESOURCE, "admin");
      const ids = {
        ...decodeUserInput(args.input),
        accountId: decodeLinkedAccountId(args.input.accountId),
      };
      const result = await this.$ctx.kernel.applicationAuthAdminManagement.unlinkUserAccount(
        ids,
        this.adminActor(),
      );
      this.clearApplicationUser(ids);
      return {
        user: await this.userResolver(ids),
        unlinkedAccountId: encodeGlobalIdByType(
          result.unlinkedAccountId,
          GlobalIdEntity.ApplicationUserLinkedAccount,
        ),
        userErrors: [],
      };
    } catch (error) {
      return {
        ...(await this.failure(
          "user",
          error,
          rejection("application_user_account_unlink", "linked_account", args.input),
        )),
        unlinkedAccountId: null,
      };
    }
  }

  private async mapApplicationOperationResult(
    organizationId: string,
    applicationId: string,
    operation: ApplicationUpdateOperationResult,
  ) {
    const type = toGraphqlApplicationOperationType(operation.type);
    const entityId =
      operation.entityId && operation.type.startsWith("user")
        ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.ApplicationUser)
        : operation.entityId && (operation.type === "fields" || operation.type === "lifecycle")
          ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.Application)
          : (operation.entityId ?? null);
    const auth =
      operation.applied &&
      (operation.type === "authentication" ||
        operation.type === "authenticationRealm" ||
        operation.authMethodId ||
        operation.provider)
        ? await this.authResolver({ organizationId, applicationId })
        : null;
    const configuration =
      operation.applied &&
      (operation.type === "authentication" || operation.type === "authenticationRealm")
        ? auth
        : null;
    const authMethod =
      operation.applied && operation.authMethodId
        ? await auth!.authMethod({ id: operation.authMethodId })
        : null;
    const provider =
      operation.applied && operation.provider
        ? await auth!.provider({ name: operation.provider })
        : null;
    if (operation.applied && operation.userId) {
      this.clearApplicationUser({ organizationId, applicationId, userId: operation.userId });
    }
    const user =
      operation.applied && operation.userId
        ? await this.userResolver({ organizationId, applicationId, userId: operation.userId })
        : null;
    return {
      type,
      applied: operation.applied,
      entityId,
      configuration,
      authMethod,
      provider,
      oauthClient:
        operation.applied && operation.oauthClient
          ? await this.resolvers.applicationOAuthClient(operation.oauthClient)
          : null,
      clientSecret: operation.applied ? (operation.clientSecret ?? null) : null,
      user,
      revokedSessionCount: operation.applied ? (operation.revokedSessionCount ?? null) : null,
      unlinkedAccountId:
        operation.applied && operation.unlinkedAccountId
          ? encodeGlobalIdByType(
              operation.unlinkedAccountId,
              GlobalIdEntity.ApplicationUserLinkedAccount,
            )
          : null,
      updatedBy: null,
      errors: operation.errors,
    };
  }
  private async providerMutation(
    input:
      | ScopedInput<ApplicationAuthProviderConfigureInput>
      | ScopedInput<ApplicationAuthProviderUpdateInput>
      | ScopedInput<ApplicationAuthProviderCredentialsRotateInput>
      | ScopedInput<ApplicationAuthProviderCredentialsDeleteInput>,
    operation: "configure" | "update" | "rotate" | "delete",
  ) {
    try {
      await this.assertApplicationAdminMutable(
        input,
        PROVIDERS_RESOURCE,
        operation === "update" ? "write" : "admin",
      );
      const base = {
        organizationId: decodeOrganizationId(input.organizationId),
        applicationId: decodeApplicationId(input.applicationId),
        provider: enumLower(input.provider),
      };
      const management = this.$ctx.kernel.applicationAuthAdminManagement;
      const result =
        operation === "configure"
          ? await management.configureProvider(
              {
                ...base,
                clientId: (input as ApplicationAuthProviderConfigureInput).clientId,
                clientSecret: (input as ApplicationAuthProviderConfigureInput).clientSecret,
                scopes: (input as ApplicationAuthProviderConfigureInput).scopes,
              },
              this.adminActor(),
            )
          : operation === "update"
            ? await management.updateProvider(
                {
                  ...base,
                  enabled: (input as ApplicationAuthProviderUpdateInput).enabled ?? undefined,
                  scopes: (input as ApplicationAuthProviderUpdateInput).scopes ?? undefined,
                },
                this.adminActor(),
              )
            : operation === "rotate"
              ? await management.rotateProviderCredentials(
                  {
                    ...base,
                    clientId: (input as ApplicationAuthProviderCredentialsRotateInput).clientId,
                    clientSecret: (input as ApplicationAuthProviderCredentialsRotateInput)
                      .clientSecret,
                  },
                  this.adminActor(),
                )
              : await management.deleteProviderCredentials(base, this.adminActor());
      this.clearApplication(result.organizationId, result.applicationId);
      const configuration = await this.authResolver(result);
      return {
        provider: await configuration.provider({ name: result.provider }),
        userErrors: [],
      };
    } catch (error) {
      const action =
        operation === "configure"
          ? "provider_configure"
          : operation === "update"
            ? "provider_update"
            : operation === "rotate"
              ? "provider_credentials_rotate"
              : "provider_credentials_delete";
      return this.failure("provider", error, rejection(action, "provider", input));
    }
  }

  private async oauthClientStateMutation(
    input:
      | ScopedOAuthClientInput<ApplicationOAuthClientEnabledSetInput>
      | ScopedOAuthClientInput<ApplicationOAuthClientSkipConsentSetInput>,
    operation: "enabled" | "skipConsent",
  ) {
    try {
      await this.assertApplicationAdminMutable(
        input,
        OAUTH_CLIENT_RESOURCE,
        operation === "enabled" ? "write" : "admin",
      );
      const base = decodeOAuthClientRevisionInput(input);
      const management = this.$ctx.kernel.applicationOAuthClientManagement;
      const client =
        operation === "enabled"
          ? await management.setEnabled(
              {
                ...base,
                enabled: (input as ApplicationOAuthClientEnabledSetInput).enabled,
              },
              this.adminActor(),
            )
          : await management.setSkipConsent(
              {
                ...base,
                skipConsent: (input as ApplicationOAuthClientSkipConsentSetInput).skipConsent,
              },
              this.adminActor(),
            );
      return {
        client: await this.resolvers.applicationOAuthClient(client),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "client",
        error,
        rejection(
          operation === "enabled" ? "oauth_client_enabled_set" : "oauth_client_skip_consent_set",
          "oauth_client",
          input,
        ),
      );
    }
  }

  private async userStatusMutation(
    input: ScopedInput<ApplicationUserStatusSetInput>,
    status: "active" | "blocked",
  ) {
    try {
      await this.assertApplicationAdminMutable(input, USERS_RESOURCE);
      const ids = decodeUserInput(input);
      await this.$ctx.kernel.applicationAuthAdminManagement.setUserStatus(
        ids,
        status,
        this.adminActor(),
      );
      this.clearApplicationUser(ids);
      return {
        user: await this.userResolver(ids),
        userErrors: [],
      };
    } catch (error) {
      return this.failure(
        "user",
        error,
        rejection(
          status === "blocked" ? "application_user_block" : "application_user_unblock",
          "application_user",
          input,
        ),
      );
    }
  }

  private applicationResolver(input: { organizationId: string; applicationId: string }) {
    return this.resolvers.application({
      id: input.applicationId,
      organizationId: input.organizationId,
      applicationsReadAuthorized: true,
    });
  }

  private authResolver(input: { organizationId: string; applicationId: string }) {
    return this.resolvers.applicationAuthConfiguration(input);
  }

  private userResolver(input: { organizationId: string; applicationId: string; userId: string }) {
    return this.resolvers.applicationUser({
      ...input,
      applicationUsersReadAuthorized: true,
    });
  }

  private clearApplication(organizationId: string, applicationId: string) {
    this.$ctx.loaders.application.clear({ id: applicationId, organizationId });
    this.$ctx.loaders.applicationAuthAdmin.clear({
      id: applicationId,
      organizationId,
    });
  }

  private clearApplicationUser(input: {
    organizationId: string;
    applicationId: string;
    userId: string;
  }) {
    this.$ctx.loaders.applicationUser.clear(input);
    this.$ctx.loaders.applicationUserSecurity.clear(input);
  }

  private adminActor() {
    return {
      id: this.$ctx.currentUser?.id ?? "",
      requestId: this.$ctx.requestId,
    };
  }

  private async assertApplicationAdminMutable(
    input: {
      organizationId: string;
      applicationId: string;
    },
    resource: ApplicationProtectedResource,
    action: ApplicationProtectedAction = "write",
  ): Promise<void> {
    const organizationId = decodeOrganizationId(input.organizationId);
    const allowed = await this.authProvider.authorize({
      subject: this.adminActor().id,
      organizationId,
      domain: "org",
      resource,
      action,
    });
    if (!allowed) {
      throw new ApplicationMutationBoundaryAuthorizationError();
    }
    await this.assertApplicationProtectedResource(input);
  }

  @ProtectedResource<
    [input: { organizationId: string; applicationId: string }],
    ApplicationMutationResolver
  >((input) => ({
    organizationId: decodeOrganizationId(input.organizationId),
    resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
    resourceId: decodeApplicationId(input.applicationId),
  }))
  private async assertApplicationProtectedResource(_input: {
    organizationId: string;
    applicationId: string;
  }): Promise<void> {
    // Enforcement is provided by @ProtectedResource.
  }

  private async failure<TField extends string>(
    field: TField,
    error: unknown,
    audit?: GraphqlRejectionAudit,
  ): Promise<Record<TField, null> & { userErrors: UserError[] }> {
    let effectiveError = error;
    if (
      (error instanceof ApplicationMutationGraphqlInputError ||
        error instanceof AuthorizationError ||
        error instanceof ServiceLinkedResourceAuthorizationError ||
        error instanceof ApplicationMutationBoundaryAuthorizationError) &&
      audit
    ) {
      try {
        await this.$ctx.kernel.applicationAuthAdminManagement.recordRejectedGraphqlMutation(
          rejectionAuditRecord(audit, error),
          this.adminActor(),
        );
      } catch (auditError) {
        effectiveError = auditError;
      }
    }
    const userError = mapManagementUserError(effectiveError);
    const managementCode =
      effectiveError instanceof ApplicationAuthAdminManagementError ||
      effectiveError instanceof ApplicationOAuthClientManagementError
        ? effectiveError.code
        : null;
    const internal =
      !(effectiveError instanceof ApplicationAuthAdminManagementError) &&
      !(effectiveError instanceof ApplicationOAuthClientManagementError) &&
      !(effectiveError instanceof AuthorizationError) &&
      !(effectiveError instanceof ServiceLinkedResourceAuthorizationError) &&
      !(effectiveError instanceof TypeAuthorizationError)
        ? true
        : managementCode === "INTERNAL_ERROR" || managementCode === "OAUTH_CLIENT_INTERNAL_ERROR";
    if (internal) {
      this.$ctx.kernel
        .getServices()
        .logger.error(
          { requestId: this.$ctx.requestId },
          "Application Admin GraphQL mutation failed",
        );
    }
    return {
      [field]: null,
      userErrors: [userError],
    } as Record<TField, null> & { userErrors: UserError[] };
  }
}

function decodeOrganizationId(value: string): string {
  return decodeMutationGlobalId(value, GlobalIdEntity.Organization);
}

function decodeApplicationId(value: string): string {
  return decodeMutationGlobalId(value, GlobalIdEntity.Application);
}

function decodeUserInput(input: { organizationId: string; applicationId: string; userId: string }) {
  return {
    organizationId: decodeOrganizationId(input.organizationId),
    applicationId: decodeApplicationId(input.applicationId),
    userId: decodeMutationGlobalId(input.userId, GlobalIdEntity.ApplicationUser),
  };
}

function decodeLinkedAccountId(value: string): string {
  return decodeMutationGlobalId(value, GlobalIdEntity.ApplicationUserLinkedAccount);
}

function decodeMutationGlobalId(value: string, type: GlobalIdEntity): string {
  try {
    return decodeGlobalIdByType(value, type);
  } catch {
    throw new ApplicationMutationGraphqlInputError();
  }
}

function decodeOAuthClientRevisionInput(input: {
  organizationId: string;
  applicationId: string;
  clientId: string;
}) {
  return {
    organizationId: decodeOrganizationId(input.organizationId),
    applicationId: decodeApplicationId(input.applicationId),
    clientId: input.clientId,
  };
}

function rejection(
  action: ApplicationAuthAdminAuditAction,
  targetType: GraphqlRejectionAudit["targetType"],
  input: object,
): GraphqlRejectionAudit {
  return {
    action,
    targetType,
    input: input as Record<string, unknown>,
  };
}

function rejectionAuditRecord(
  audit: GraphqlRejectionAudit,
  error:
    | ApplicationMutationGraphqlInputError
    | AuthorizationError
    | ServiceLinkedResourceAuthorizationError
    | ApplicationMutationBoundaryAuthorizationError,
) {
  const organizationId = tryDecodeAuditGlobalId(
    audit.input.organizationId,
    GlobalIdEntity.Organization,
  );
  const applicationId = tryDecodeAuditGlobalId(
    audit.input.applicationId,
    GlobalIdEntity.Application,
  );
  const authorizationFailure =
    error instanceof AuthorizationError ||
    error instanceof ServiceLinkedResourceAuthorizationError ||
    error instanceof ApplicationMutationBoundaryAuthorizationError;
  return {
    action: audit.action,
    targetType: audit.targetType,
    organizationId,
    applicationId,
    targetId: auditTargetId(audit),
    ...(authorizationFailure ? { reasonCategory: "authorization" as const } : {}),
    ...(error instanceof ServiceLinkedResourceAuthorizationError
      ? {
          safeDiff: {
            blockedByServiceLinkedBinding: true,
            resourceKind: error.details.resourceKind,
            linkedService: error.details.linkedService,
            linkedOwnerType: error.details.linkedOwnerType,
          },
        }
      : {}),
  };
}

function tryDecodeAuditGlobalId(value: unknown, type: GlobalIdEntity): string | null {
  if (typeof value !== "string") {
    return null;
  }
  try {
    return decodeGlobalIdByType(value, type);
  } catch {
    return null;
  }
}

function auditTargetId(audit: GraphqlRejectionAudit): string | undefined {
  if (audit.targetType === "application") {
    return (
      tryDecodeAuditGlobalId(audit.input.applicationId, GlobalIdEntity.Application) ?? undefined
    );
  }
  if (audit.targetType === "application_user") {
    return tryDecodeAuditGlobalId(audit.input.userId, GlobalIdEntity.ApplicationUser) ?? undefined;
  }
  if (audit.targetType === "linked_account") {
    return (
      tryDecodeAuditGlobalId(audit.input.accountId, GlobalIdEntity.ApplicationUserLinkedAccount) ??
      undefined
    );
  }
  const candidate =
    audit.targetType === "provider"
      ? audit.input.provider
      : audit.targetType === "auth_method"
        ? audit.input.methodId
        : audit.targetType === "oauth_client"
          ? audit.input.clientId
          : undefined;
  if (typeof candidate !== "string" || candidate.length > 512) {
    return undefined;
  }
  return candidate.toLowerCase();
}

function mapApplicationUpdateOperations(
  organizationId: string,
  applicationId: string,
  input: ApplicationUpdateInput,
): { operations: ApplicationUpdateOperation[]; userErrors: UserError[] } {
  const scope = { organizationId, applicationId };
  const operations: ApplicationUpdateOperation[] = [];
  const userErrors: UserError[] = [];
  if (input.fields) {
    operations.push({
      type: "fields",
      command: {
        ...scope,
        name: input.fields.name ?? undefined,
        displayName: input.fields.displayName ?? undefined,
        description: input.fields.description === undefined ? undefined : input.fields.description,
      },
    });
  }
  if (input.lifecycle) {
    operations.push({ type: "lifecycle", command: scope });
  }
  if (input.authentication) {
    const auth = input.authentication;
    operations.push({
      type: "authentication",
      command: {
        ...scope,
        registrationMode: enumLower(auth.registrationMode),
        emailVerificationRequired: auth.emailVerificationRequired ?? undefined,
        accessTokenTtlSeconds: auth.accessTokenTtlSeconds ?? undefined,
        idTokenTtlSeconds: auth.idTokenTtlSeconds ?? undefined,
        refreshTokenTtlSeconds: auth.refreshTokenTtlSeconds ?? undefined,
        sessionTtlSeconds: auth.sessionTtlSeconds ?? undefined,
        branding: auth.branding
          ? {
              displayName:
                auth.branding.displayName === undefined ? undefined : auth.branding.displayName,
              headline: auth.branding.headline === undefined ? undefined : auth.branding.headline,
              logoUrl: auth.branding.logoUrl === undefined ? undefined : auth.branding.logoUrl,
              primaryColor:
                auth.branding.primaryColor === null ? null : enumLower(auth.branding.primaryColor),
              backgroundColor:
                auth.branding.backgroundColor === null
                  ? null
                  : enumLower(auth.branding.backgroundColor),
            }
          : undefined,
        defaultLocale: auth.defaultLocale == null ? undefined : (auth.defaultLocale as "en"),
        trustedOrigins: auth.trustedOrigins ?? undefined,
        emailDelivery: auth.emailDelivery ?? undefined,
      },
    });
  }
  if (input.authenticationRealmEnabled !== null && input.authenticationRealmEnabled !== undefined) {
    operations.push({
      type: "authenticationRealm",
      command: { ...scope, enabled: input.authenticationRealmEnabled },
    });
  }
  for (const method of input.authenticationMethods ?? []) {
    operations.push({
      type: "authenticationMethod",
      command: {
        ...scope,
        methodId: enumLower(String(method.methodId)) as "password" | "email_otp",
        enabledCapabilities: method.enabledCapabilities.map((capability) =>
          enumLower(capability),
        ) as ("sign_in" | "sign_up" | "password_reset")[],
      },
    });
  }
  for (const provider of input.authenticationProviders ?? []) {
    const selected =
      provider.action === "CONFIGURE"
        ? provider.configure
        : provider.action === "UPDATE"
          ? provider.update
          : provider.action === "ROTATE_CREDENTIALS"
            ? provider.rotateCredentials
            : provider.deleteCredentials;
    if (!selected) {
      userErrors.push(
        createUserError(
          "INVALID_INPUT",
          `Provider operation ${provider.action} requires its matching input`,
          ["operations", "authenticationProviders"],
        ),
      );
      continue;
    }
    const base = { ...scope, provider: enumLower(selected.provider) };
    if (provider.action === "CONFIGURE" && provider.configure) {
      operations.push({
        type: "providerConfigure",
        command: {
          ...base,
          clientId: provider.configure.clientId,
          clientSecret: provider.configure.clientSecret,
          scopes: provider.configure.scopes,
        },
      });
    } else if (provider.action === "UPDATE" && provider.update) {
      operations.push({
        type: "providerUpdate",
        command: {
          ...base,
          enabled: provider.update.enabled ?? undefined,
          scopes: provider.update.scopes ?? undefined,
        },
      });
    } else if (provider.action === "ROTATE_CREDENTIALS" && provider.rotateCredentials) {
      operations.push({
        type: "providerCredentialsRotate",
        command: {
          ...base,
          clientId: provider.rotateCredentials.clientId,
          clientSecret: provider.rotateCredentials.clientSecret,
        },
      });
    } else {
      operations.push({ type: "providerCredentialsDelete", command: base });
    }
  }
  for (const client of input.oauthClients ?? []) {
    if (client.action === "CREATE" && client.create) {
      operations.push({
        type: "oauthClientCreate",
        command: {
          ...scope,
          name: client.create.name,
          clientType: enumLower(client.create.clientType),
          environment: enumLower(client.create.environment),
          redirectUris: client.create.redirectUris,
          postLogoutRedirectUris: client.create.postLogoutRedirectUris ?? undefined,
          skipConsent: client.create.skipConsent ?? undefined,
          enableEndSession: client.create.enableEndSession ?? undefined,
        },
      });
      continue;
    }
    if (!client.clientId) {
      userErrors.push(
        createUserError("INVALID_INPUT", `${client.action} requires clientId`, [
          "operations",
          "oauthClients",
        ]),
      );
      continue;
    }
    const base = { ...scope, clientId: client.clientId };
    if (client.action === "UPDATE" && client.update) {
      operations.push({
        type: "oauthClientUpdate",
        command: {
          ...base,
          name: client.update.name ?? undefined,
          environment: enumLower(client.update.environment),
          redirectUris: client.update.redirectUris ?? undefined,
          postLogoutRedirectUris: client.update.postLogoutRedirectUris ?? undefined,
          enableEndSession: client.update.enableEndSession ?? undefined,
        },
      });
    } else if (client.action === "SET_ENABLED" && client.enabled != null) {
      operations.push({
        type: "oauthClientEnabledSet",
        command: { ...base, enabled: client.enabled },
      });
    } else if (client.action === "SET_SKIP_CONSENT" && client.skipConsent != null) {
      operations.push({
        type: "oauthClientSkipConsentSet",
        command: { ...base, skipConsent: client.skipConsent },
      });
    } else if (client.action === "ROTATE_SECRET") {
      operations.push({ type: "oauthClientSecretRotate", command: base });
    } else if (client.action === "ARCHIVE") {
      operations.push({ type: "oauthClientArchive", command: base });
    } else {
      userErrors.push(
        createUserError("INVALID_INPUT", `${client.action} requires its matching input`, [
          "operations",
          "oauthClients",
        ]),
      );
    }
  }
  for (const user of input.users ?? []) {
    try {
      const command = {
        ...scope,
        userId: decodeMutationGlobalId(user.userId, GlobalIdEntity.ApplicationUser),
      };
      if (user.action === "BLOCK" || user.action === "UNBLOCK") {
        operations.push({ type: user.action === "BLOCK" ? "userBlock" : "userUnblock", command });
      } else if (user.action === "REVOKE_SESSIONS") {
        operations.push({ type: "userSessionsRevoke", command });
      } else if (user.accountId) {
        operations.push({
          type: "userAccountUnlink",
          command: {
            ...command,
            accountId: decodeMutationGlobalId(
              user.accountId,
              GlobalIdEntity.ApplicationUserLinkedAccount,
            ),
          },
        });
      } else {
        userErrors.push(
          createUserError("INVALID_INPUT", "UNLINK_ACCOUNT requires accountId", [
            "operations",
            "users",
            "accountId",
          ]),
        );
      }
    } catch {
      userErrors.push(
        createUserError("INVALID_ID", "Invalid application user operation ID", [
          "operations",
          "users",
        ]),
      );
    }
  }
  return { operations, userErrors };
}

function toGraphqlApplicationOperationType(
  type: ApplicationUpdateOperation["type"],
): ApplicationOperationType {
  if (type === "fields") {
    return ApplicationOperationType.Fields;
  }
  if (type === "lifecycle") {
    return ApplicationOperationType.Lifecycle;
  }
  if (type === "authentication") {
    return ApplicationOperationType.Authentication;
  }
  if (type === "authenticationRealm") {
    return ApplicationOperationType.AuthenticationRealm;
  }
  if (type === "authenticationMethod") {
    return ApplicationOperationType.AuthenticationMethod;
  }
  if (type.startsWith("provider")) {
    return ApplicationOperationType.AuthenticationProvider;
  }
  if (type.startsWith("oauthClient")) {
    return ApplicationOperationType.OauthClient;
  }
  return ApplicationOperationType.User;
}

function enumLower<T extends string>(value: T): Lowercase<T>;
function enumLower<T extends string>(value: T | null | undefined): Lowercase<T> | undefined;
function enumLower<T extends string>(value: T | null | undefined) {
  return value == null ? undefined : value.toLowerCase();
}

function createUserError(code: string, message: string, field: string[] | null): UserError {
  return { code, message, field };
}

function mapManagementUserError(error: unknown): UserError {
  if (error instanceof AuthorizationError) {
    const authorizationError = error.errors[0];
    return authorizationError
      ? {
          code: authorizationError.code ?? "FORBIDDEN",
          message: authorizationError.message,
          field: authorizationError.field ?? null,
        }
      : {
          code: "FORBIDDEN",
          message: "Application realm operation is not permitted",
          field: null,
        };
  }
  if (error instanceof TypeAuthorizationError) {
    return {
      code: "FORBIDDEN",
      message: "Application realm operation is not permitted",
      field: null,
    };
  }
  if (error instanceof ServiceLinkedResourceAuthorizationError) {
    return {
      code: error.code,
      message: error.message,
      field: null,
    };
  }
  if (
    error instanceof ApplicationAuthAdminManagementError ||
    error instanceof ApplicationOAuthClientManagementError
  ) {
    const internal =
      error.code === "INTERNAL_ERROR" || error.code === "OAUTH_CLIENT_INTERNAL_ERROR";
    return {
      code: internal ? "INTERNAL_ERROR" : error.code,
      message: internal ? "Application realm operation failed" : error.message,
      field: errorField(error.code),
    };
  }
  return {
    code: "INVALID_INPUT",
    message: "Application realm input is invalid",
    field: null,
  };
}

function errorField(code: string): string[] | null {
  if (code === "DUPLICATE_VALUE") {
    return ["name"];
  }
  if (code.includes("APPLICATION_USER_ACCOUNT")) {
    return ["accountId"];
  }
  if (code.includes("APPLICATION_USER")) {
    return ["userId"];
  }
  if (code.includes("PROVIDER")) {
    return ["provider"];
  }
  if (code.includes("OAUTH_CLIENT")) {
    return ["clientId"];
  }
  if (code.includes("APPLICATION_NOT_FOUND")) {
    return ["applicationId"];
  }
  return null;
}
