import { RedisApplicationAuthRateLimitAdapter } from "./services/RedisApplicationAuthRateLimitAdapter.js";
import { loadWorkerProviders } from "./worker-providers.js";
import { Module } from "@nestjs/common";

import {
  BrokerModule,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  getBrokerToken,
  WORKFLOW_REGISTRY,
  type DatabaseClient,
  type DrizzleDataSource,
  type ServiceBroker,
  type WorkflowRegistry,
} from "@zaytra/service-runtime";
import { IamNestService } from "./iam.nest-service.js";
import { IamBrokerActions } from "./actions/index.js";

import { Kernel } from "./kernel/Kernel.js";
import {
  APPLICATION_AUTH_EMAIL_DELIVERY_PORT,
  type ApplicationAuthEmailDeliveryPort,
} from "./services/ApplicationAuthEmailDeliveryPort.js";
import {
  APPLICATION_AUTH_RATE_LIMIT_PORT,
  InMemoryApplicationAuthRateLimitAdapter,
  type ApplicationAuthRateLimitPort,
} from "./services/ApplicationAuthRateLimiter.js";
import {
  APPLICATION_AUTH_AUDIT_PORT,
  type ApplicationAuthAuditPort,
} from "./services/ApplicationAuthAuditService.js";
import {
  APPLICATION_AUTH_ADMIN_AUDIT_PORT,
  type ApplicationAuthAdminAuditPort,
} from "./services/ApplicationAuthAdminAuditPort.js";
import {
  APPLICATION_AUTH_PROVIDER_VALIDATION_PORT,
  e2eApplicationAuthProviderValidationPort,
  type ApplicationAuthProviderValidationPort,
} from "./services/ApplicationAuthProviderValidationPort.js";
import {
  APPLICATION_AUTH_LIVE_STATE_INVALIDATION_PORT,
  type ApplicationAuthLiveStateInvalidationPort,
} from "./events/application-auth/index.js";
import { getConfig, isSandbox, getServiceConfig } from "@zaytra/service-config";
import { resolveIamHttpRuntimeConfiguration } from "./api/http/iamHttpConfiguration.js";
import { FileEventHandlers } from "./handlers/FileEventHandlers.js";

const iamConfig = getServiceConfig("iam");

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "iam" })],
  providers: [
    ...(await loadWorkerProviders()),
    IamBrokerActions,
    {
      provide: Kernel,
      inject: [
        getBrokerToken("iam"),
        WORKFLOW_REGISTRY,
        DATABASE_CLIENT,
        DBOS_DATASOURCE,
        { token: APPLICATION_AUTH_EMAIL_DELIVERY_PORT, optional: true },
        { token: APPLICATION_AUTH_RATE_LIMIT_PORT, optional: true },
        { token: APPLICATION_AUTH_AUDIT_PORT, optional: true },
        { token: APPLICATION_AUTH_ADMIN_AUDIT_PORT, optional: true },
        { token: APPLICATION_AUTH_PROVIDER_VALIDATION_PORT, optional: true },
        { token: APPLICATION_AUTH_LIVE_STATE_INVALIDATION_PORT, optional: true },
      ],
      useFactory: async (
        broker: ServiceBroker,
        workflow: WorkflowRegistry,
        dbClient: DatabaseClient,
        dataSource: DrizzleDataSource,
        applicationAuthEmailDelivery?: ApplicationAuthEmailDeliveryPort,
        applicationAuthRateLimit?: ApplicationAuthRateLimitPort,
        applicationAuthAudit?: ApplicationAuthAuditPort,
        applicationAuthAdminAudit?: ApplicationAuthAdminAuditPort,
        applicationAuthProviderValidation?: ApplicationAuthProviderValidationPort,
        applicationAuthLiveStateInvalidation?: ApplicationAuthLiveStateInvalidationPort,
      ) => {
        const http = resolveIamHttpRuntimeConfiguration(iamConfig);
        if (!applicationAuthRateLimit) {
          if (isSandbox(iamConfig.global)) {
            applicationAuthRateLimit = new InMemoryApplicationAuthRateLimitAdapter();
          } else {
            const cache = getConfig().cache;
            const shared = new RedisApplicationAuthRateLimitAdapter(
              cache?.upstash_url || process.env.UPSTASH_REDIS_REST_URL || "",
              cache?.upstash_token || process.env.UPSTASH_REDIS_REST_TOKEN || "",
            );
            await shared.assertReady();
            applicationAuthRateLimit = shared;
          }
        }
        return Kernel.create(broker, workflow, dbClient, dataSource, {
          applicationAuthPublicBaseUrl: http.publicBaseUrl,
          applicationAuthEmailDelivery,
          applicationAuthRateLimit,
          applicationAuthAudit,
          applicationAuthAdminAudit,
          applicationAuthProviderValidation:
            applicationAuthProviderValidation ??
            (process.env.IAM_E2E_PROVIDER_VALIDATION === "true"
              ? e2eApplicationAuthProviderValidationPort
              : undefined),
          applicationAuthLiveStateInvalidation,
        });
      },
    },

    IamNestService,
    FileEventHandlers,
  ],
})
export class IamModule {}

export {
  APPLICATION_AUTH_EMAIL_DELIVERY_PORT,
  type ApplicationAuthEmailDeliveryPort,
} from "./services/ApplicationAuthEmailDeliveryPort.js";
export {
  APPLICATION_AUTH_SMS_DELIVERY_PORT,
  type ApplicationAuthSmsDeliveryPort,
} from "./services/ApplicationAuthSmsDeliveryPort.js";
export {
  APPLICATION_AUTH_SMS_PROVIDER_AVAILABILITY_PORT,
  type ApplicationAuthSmsProviderAvailabilityPort,
} from "./services/ApplicationAuthSmsProviderAvailabilityPort.js";
export {
  APPLICATION_AUTH_RATE_LIMIT_PORT,
  type ApplicationAuthRateLimitPort,
} from "./services/ApplicationAuthRateLimiter.js";
export {
  APPLICATION_AUTH_AUDIT_PORT,
  type ApplicationAuthAuditPort,
  type ApplicationAuthAuditEvent,
} from "./services/ApplicationAuthAuditService.js";
export {
  APPLICATION_AUTH_ADMIN_AUDIT_PORT,
  type ApplicationAuthAdminAuditPort,
  type ApplicationAuthAdminAuditRecord,
  type ApplicationAuthAdminAuditAction,
} from "./services/ApplicationAuthAdminAuditPort.js";
export {
  ApplicationOAuthClientManagementService,
  ApplicationOAuthClientManagementError,
  type ApplicationOAuthClient,
  type ApplicationOAuthClientAdminActor,
  type ApplicationOAuthClientCacheInvalidator,
  type ApplicationOAuthClientFirstPartyPolicy,
  type ApplicationOAuthClientTransactionRunner,
  type ListOAuthClientsInput,
  type GetOAuthClientInput,
  type CreateOAuthClientInput,
  type CreateOAuthClientResult,
  type UpdateOAuthClientInput,
  type SetOAuthClientEnabledInput,
  type SetOAuthClientSkipConsentInput,
  type RotateOAuthClientSecretInput,
  type RotateSecretResult,
  type ArchiveOAuthClientInput,
  type OAuthClientPage,
} from "./services/ApplicationOAuthClientManagementService.js";
export {
  ApplicationAuthAdminManagementService,
  ApplicationAuthAdminManagementError,
  type ApplicationAuthAdminActor,
  type ApplicationAuthAdminInvalidator,
  type ApplicationAuthAdminTransactionRunner,
  type ApplicationAuthProviderValidationResult,
} from "./services/ApplicationAuthAdminManagementService.js";
export {
  APPLICATION_AUTH_PROVIDER_VALIDATION_PORT,
  type ApplicationAuthProviderValidationPort,
  type ApplicationAuthProviderValidationRequest,
  type ApplicationAuthProviderValidationOutcome,
} from "./services/ApplicationAuthProviderValidationPort.js";
export { OAuthClientSecretCodec } from "./services/OAuthClientSecretCodec.js";
export {
  ApplicationTokenValidationService,
  type ApplicationTokenValidationResult,
  type ApplicationTokenValidationReasonCategory,
  type ValidateApplicationTokenInput,
} from "./services/ApplicationTokenValidationService.js";
export {
  APPLICATION_AUTH_LIVE_STATE_INVALIDATION_PORT,
  type ApplicationAuthLiveStateInvalidationPort,
  type ApplicationAuthLiveStateInvalidationEvent,
} from "./events/application-auth/index.js";
