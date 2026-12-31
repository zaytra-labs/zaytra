import { apiTimestamp } from "@zaytra/graphql-admin-foundation";
import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import {
  ACCOUNT_OPERATIONS,
  AccountError,
  accountCommand,
  invalidAccountInput,
  type AccountOperation,
  type AccountSubject,
  type EnrollmentSubject,
} from "../../../auth/accountCommands.js";
import { callAuthProvider } from "../../../auth/AuthOperations.js";
import { sessionCookie } from "../../../auth/providerSession.js";
import type { ApplicationHeadlessSession } from "../../../repositories/ApplicationAuthorizationContextRepository.js";
import type { AuthRealmRuntime } from "../../../auth/AuthRealmFactory.js";
import type { Kernel } from "../../../kernel/Kernel.js";
import { AuthAccountRepository } from "../../../repositories/AuthAccountRepository.js";
import { ApplicationAuthRateLimitError } from "../../../services/ApplicationAuthRateLimiter.js";

export async function executeAccount(
  kernel: Kernel,
  runtime: AuthRealmRuntime,
  requestId: string,
  subject: AccountSubject | EnrollmentSubject,
  operation: AccountOperation,
  body: unknown,
  session: ApplicationHeadlessSession,
  headers: Headers,
) {
  const { realm, secretKeyVersion } = runtime;
  const { userId, clientId } = "grant" in subject ? subject.grant : subject.enrollment;
  const factorMethod = operation.startsWith("two-factor/") ? ("two_factor" as const) : undefined;
  const audit = {
    realm,
    secretKeyVersion,
    requestId,
    channel: subject.channel,
    actorId: userId,
    clientId,
    action: ACCOUNT_OPERATIONS[operation].action,
    method:
      operation === "email/change" ||
      operation === "password/change" ||
      operation === "password/set"
        ? ("password" as const)
        : factorMethod,
  };
  try {
    if (
      "enrollment" in subject &&
      (session.id !== subject.enrollment.sessionId ||
        session.userId !== subject.enrollment.userId ||
        (operation !== "two-factor/enable" && operation !== "two-factor/confirm"))
    ) {
      throw invalidAccountInput();
    }
    const command = accountCommand(runtime.policy, operation, body);
    const repository = new AuthAccountRepository(kernel.db, kernel.authDelivery);
    if (command.operation === "sessions") {
      if (!("grant" in subject)) {
        throw invalidAccountInput();
      }
      const result = await repository.sessions(runtime, subject);
      await kernel.applicationAuthAudit.record({
        ...audit,
        outcome: "success",
        reasonCategory: "success",
      });
      return {
        ...result,
        sessions: result.sessions.map((session) => ({
          ...session,
          createdAt: apiTimestamp(session.createdAt),
          updatedAt: apiTimestamp(session.updatedAt),
          expiresAt: apiTimestamp(session.expiresAt),
        })),
      };
    }
    // Every operation that hashes or checks a password counts against the per-user limit.
    if (
      "currentPassword" in command ||
      command.operation === "password/set" ||
      operation.startsWith("two-factor/")
    ) {
      await kernel.applicationAuthRateLimiter.assertAccountPassword({
        realmId: realm.id,
        userId,
        secret: kernel.applicationAuthSecrets.derivePurposeSecret(
          realm,
          secretKeyVersion,
          "rate-limit",
        ),
      });
    }
    if (command.operation === "email/change" && command.confirm_uri) {
      if (!clientId) {
        throw invalidAccountInput();
      }
      const page = new URL(command.confirm_uri);
      const client = await kernel.repository.applicationOAuthClient.findActiveAuthorizationClient(
        realm,
        clientId,
      );
      if (
        !["https:", "http:"].includes(page.protocol) ||
        page.username ||
        page.password ||
        page.hash ||
        page.search ||
        !client?.redirectUris.some((uri) => new URL(uri).origin === page.origin)
      ) {
        throw invalidAccountInput();
      }
    }
    const result = await repository.change(runtime, subject, command, async (path, fields) => {
      const providerHeaders = new Headers(headers);
      providerHeaders.set("cookie", await sessionCookie(runtime, session));
      return callAuthProvider(runtime, providerHeaders, path, fields);
    });
    if (realm.kind === "application") {
      await kernel.applicationAuthLiveStateInvalidation.publish({
        schemaVersion: 1,
        kind: "user",
        applicationId: realm.applicationId,
        userId,
        occurredAt: fromEpochMilliseconds(Date.now()),
      });
      if (
        (result.status === "email_changed" || result.status === "profile_updated") &&
        result.changedFields.length > 0
      ) {
        await kernel.applicationUserLifecycle.projectionChanged({
          applicationId: realm.applicationId,
          organizationId: realm.organizationId,
          applicationUserId: userId,
          changedFields: result.changedFields,
          updatedAt: result.updatedAt,
        });
      }
    }
    await kernel.applicationAuthAudit.record({
      ...audit,
      outcome: "success",
      reasonCategory: "success",
    });
    return result.status === "email_changed" || result.status === "profile_updated"
      ? { status: result.status }
      : result;
  } catch (error) {
    const failure = error instanceof ApplicationAuthRateLimitError ? "rate_limited" : "unknown";
    await kernel.applicationAuthAudit.record({
      ...audit,
      outcome: "failure",
      reasonCategory: error instanceof AccountError ? error.reason : failure,
    });
    throw error;
  }
}
