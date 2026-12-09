import { BaseScript } from "../../../kernel/BaseScript.js";
import type {
  ApplicationUpdateOperation,
  ApplicationUpdateOperationExecutionResult,
  ApplicationUpdateWorkflowInput,
} from "../dto/index.js";

interface ApplicationUpdateOperationScriptInput {
  readonly operation: ApplicationUpdateOperation;
  readonly actor: ApplicationUpdateWorkflowInput["actor"];
}

/** Local database operation executed inside the aggregate transactional checkpoint. */
export class ApplicationUpdateOperationScript extends BaseScript<
  ApplicationUpdateOperationScriptInput,
  ApplicationUpdateOperationExecutionResult
> {
  /** Business errors are mapped by the aggregate and must not be logged as infrastructure faults. */
  override run(params: ApplicationUpdateOperationScriptInput) {
    return this.execute(params);
  }

  protected async execute({ operation, actor }: ApplicationUpdateOperationScriptInput) {
    const admin = this.services.applicationAuthAdminManagement;
    const oauth = this.services.applicationOAuthClientManagement;
    switch (operation.type) {
      case "fields": {
        const result = await admin.updateApplication(operation.command, actor);
        return { entityId: result.applicationId };
      }
      case "lifecycle": {
        const result = await admin.archiveApplication(operation.command, actor);
        return { entityId: result.applicationId };
      }
      case "authentication": {
        const result = await admin.updateAuth(operation.command, actor);
        return { entityId: result.applicationId };
      }
      case "authenticationRealm": {
        const result = await admin.setRealmEnabled(operation.command, actor);
        return { entityId: result.applicationId };
      }
      case "authenticationMethod": {
        const result = await admin.updateAuthMethod(operation.command, actor);
        return { entityId: result.applicationId, authMethodId: result.methodId };
      }
      case "providerConfigure": {
        const result = await admin.configureProvider(operation.command, actor);
        return { entityId: result.applicationId, provider: result.provider };
      }
      case "providerUpdate": {
        const result = await admin.updateProvider(operation.command, actor);
        return { entityId: result.applicationId, provider: result.provider };
      }
      case "providerCredentialsRotate": {
        const result = await admin.rotateProviderCredentials(operation.command, actor);
        return { entityId: result.applicationId, provider: result.provider };
      }
      case "providerCredentialsDelete": {
        const result = await admin.deleteProviderCredentials(operation.command, actor);
        return { entityId: result.applicationId, provider: result.provider };
      }
      case "oauthClientCreate": {
        const result = await oauth.create(operation.command, actor);
        return {
          entityId: result.client.clientId,
          oauthClient: result.client,
          clientSecret: result.clientSecret,
        };
      }
      case "oauthClientUpdate": {
        const client = await oauth.update(operation.command, actor);
        return { entityId: client.clientId, oauthClient: client };
      }
      case "oauthClientEnabledSet": {
        const client = await oauth.setEnabled(operation.command, actor);
        return { entityId: client.clientId, oauthClient: client };
      }
      case "oauthClientSkipConsentSet": {
        const client = await oauth.setSkipConsent(operation.command, actor);
        return { entityId: client.clientId, oauthClient: client };
      }
      case "oauthClientSecretRotate": {
        const result = await oauth.rotateSecret(operation.command, actor);
        return {
          entityId: result.client.clientId,
          oauthClient: result.client,
          clientSecret: result.clientSecret,
        };
      }
      case "oauthClientArchive": {
        const client = await oauth.archive(operation.command, actor);
        return { entityId: client.clientId, oauthClient: client };
      }
      case "userBlock":
      case "userUnblock": {
        const user = await admin.setUserStatus(
          operation.command,
          operation.type === "userBlock" ? "blocked" : "active",
          actor,
        );
        return { entityId: user.id, userId: user.id };
      }
      case "userSessionsRevoke": {
        const result = await admin.revokeAllUserSessions(operation.command, actor);
        return {
          entityId: result.user.id,
          userId: result.user.id,
          revokedSessionCount: result.revokedCount,
        };
      }
      case "userAccountUnlink": {
        const result = await admin.unlinkUserAccount(operation.command, actor);
        return {
          entityId: result.user.id,
          userId: result.user.id,
          unlinkedAccountId: result.unlinkedAccountId,
        };
      }
    }
  }

  protected handleError(error: unknown): ApplicationUpdateOperationExecutionResult {
    throw error;
  }
}
