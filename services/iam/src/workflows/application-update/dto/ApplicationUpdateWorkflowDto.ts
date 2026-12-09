import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { ApplicationAuthAdminManagementService } from "../../../services/ApplicationAuthAdminManagementService.js";
import type { ApplicationOAuthClientManagementService } from "../../../services/ApplicationOAuthClientManagementService.js";

type AdminManagement = ApplicationAuthAdminManagementService;
type OAuthManagement = ApplicationOAuthClientManagementService;

export type ApplicationUpdateOperation =
  | {
      readonly type: "fields";
      readonly command: Parameters<AdminManagement["updateApplication"]>[0];
    }
  | {
      readonly type: "lifecycle";
      readonly command: Parameters<AdminManagement["archiveApplication"]>[0];
    }
  | {
      readonly type: "authentication";
      readonly command: Parameters<AdminManagement["updateAuth"]>[0];
    }
  | {
      readonly type: "authenticationRealm";
      readonly command: Parameters<AdminManagement["setRealmEnabled"]>[0];
    }
  | {
      readonly type: "authenticationMethod";
      readonly command: Parameters<AdminManagement["updateAuthMethod"]>[0];
    }
  | {
      readonly type: "providerConfigure";
      readonly command: Parameters<AdminManagement["configureProvider"]>[0];
    }
  | {
      readonly type: "providerUpdate";
      readonly command: Parameters<AdminManagement["updateProvider"]>[0];
    }
  | {
      readonly type: "providerCredentialsRotate";
      readonly command: Parameters<AdminManagement["rotateProviderCredentials"]>[0];
    }
  | {
      readonly type: "providerCredentialsDelete";
      readonly command: Parameters<AdminManagement["deleteProviderCredentials"]>[0];
    }
  | {
      readonly type: "oauthClientCreate";
      readonly command: Parameters<OAuthManagement["create"]>[0];
    }
  | {
      readonly type: "oauthClientUpdate";
      readonly command: Parameters<OAuthManagement["update"]>[0];
    }
  | {
      readonly type: "oauthClientEnabledSet";
      readonly command: Parameters<OAuthManagement["setEnabled"]>[0];
    }
  | {
      readonly type: "oauthClientSkipConsentSet";
      readonly command: Parameters<OAuthManagement["setSkipConsent"]>[0];
    }
  | {
      readonly type: "oauthClientSecretRotate";
      readonly command: Parameters<OAuthManagement["rotateSecret"]>[0];
    }
  | {
      readonly type: "oauthClientArchive";
      readonly command: Parameters<OAuthManagement["archive"]>[0];
    }
  | {
      readonly type: "userBlock" | "userUnblock";
      readonly command: Parameters<AdminManagement["setUserStatus"]>[0];
    }
  | {
      readonly type: "userSessionsRevoke";
      readonly command: Parameters<AdminManagement["revokeAllUserSessions"]>[0];
    }
  | {
      readonly type: "userAccountUnlink";
      readonly command: Parameters<AdminManagement["unlinkUserAccount"]>[0];
    };

export interface ApplicationUpdateWorkflowInput {
  readonly organizationId: string;
  readonly applicationId: string;
  readonly operations: readonly ApplicationUpdateOperation[];
  readonly actor: { readonly id: string; readonly requestId: string };
  readonly context: IamRunScriptContext;
}

export interface ApplicationUpdateOperationResult {
  readonly type: ApplicationUpdateOperation["type"];
  readonly applied: boolean;
  readonly entityId?: string;
  readonly authMethodId?: string;
  readonly provider?: string;
  readonly oauthClient?: unknown;
  readonly clientSecret?: string | null;
  readonly userId?: string;
  readonly revokedSessionCount?: number;
  readonly unlinkedAccountId?: string;
  readonly errors: readonly UserError[];
}

export type ApplicationUpdateOperationExecutionResult = Omit<
  ApplicationUpdateOperationResult,
  "type" | "applied" | "errors"
>;

export interface ApplicationUpdateWorkflowResult {
  readonly application: { readonly organizationId: string; readonly applicationId: string } | null;
  readonly operationResults: readonly ApplicationUpdateOperationResult[];
  readonly userErrors: readonly UserError[];
}

export interface ApplicationUpdateChanges {
  readonly appliedOperationPositions: readonly number[];
  readonly invalidations: readonly ApplicationUpdateInvalidation[];
  readonly statusChanges: readonly ApplicationUserStatusChange[];
}

export interface ApplicationUpdateInvalidation {
  readonly kind: "application" | "client" | "user";
  readonly applicationId: string;
  readonly clientId?: string;
  readonly userId?: string;
}

export interface ApplicationUserStatusChange {
  readonly position: number;
  readonly organizationId: string;
  readonly applicationId: string;
  readonly applicationUserId: string;
  readonly previousStatus: "active" | "blocked";
  readonly status: "active" | "blocked";
  readonly changedAt: string;
}
