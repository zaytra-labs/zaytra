import { isDate } from "node:util/types";
import { fromEpochMilliseconds, instant } from "@zaytra/drizzle-query/time";
import {
  assertAuthEffectsRecorded,
  recordAuthEffect,
} from "../services/ApplicationAuthAuditService.js";
import {
  lockProviderSessions,
  operatorAssigned,
} from "../repositories/auth-session/lockSessions.js";
import { queueAfterTransactionHook } from "@better-auth/core/context";
import { platformBinding } from "./platformBootstrap.js";
import { v7 as uuidv7 } from "uuid";
import { liveRecoveryRecipient, recordProof } from "./authProofs.js";
import { credentialOperation, type CredentialOperation } from "./credentialOperation.js";
import { readyOrganization } from "../repositories/organization/organizationReadiness.js";
import {
  createAdapterFactory,
  type AdapterFactoryConfig,
  type AdapterFactoryCustomizeAdapterCreator,
  type CleanedWhere,
  type CustomAdapter,
  type DBAdapterInstance as CoreDBAdapterInstance,
} from "@better-auth/core/db/adapter";
import { APIError, BASE_ERROR_CODES, BetterAuthError } from "@better-auth/core/error";
import type { BetterAuthOptions as CoreBetterAuthOptions } from "@better-auth/core";
import type { BetterAuthOptions, DBAdapterInstance } from "better-auth";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  is,
  Column,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import {
  AuthUserRepository,
  type ProjectionChange,
} from "../repositories/user/AuthUserRepository.js";
import type { ApplicationUserLifecyclePort } from "../services/ApplicationUserLifecyclePort.js";
import { assertExchangeOpen, exchangeRequest } from "./exchangeContext.js";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import {
  account,
  application,
  platformRealmId,
  authRealm,
  authUser,
  twoFactor,
  applicationAuthConfiguration,
  applicationOauthAccessToken,
  applicationOauthClient,
  applicationOauthClientResource,
  applicationOauthConsent,
  applicationOauthRefreshToken,
  applicationOauthResource,
  applicationUser,
  jwks,
  organization,
  session,
  user,
  verification,
} from "../repositories/models/index.js";
import { assertApplicationId, type AuthRealm } from "./AuthScope.js";
import {
  authPayloadContext,
  type ApplicationAuthKeyring,
} from "../services/ApplicationAuthKeyring.js";
import { createApplicationResource } from "./applicationAuthConfiguration.js";
import {
  APPLICATION_OAUTH_GRANT_TYPES,
  APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
  APPLICATION_OAUTH_RESPONSE_TYPES,
  createApplicationOAuthClientPolicyMetadata,
  hasExactStringValues,
} from "./applicationOAuthPolicy.js";
import {
  createApplicationAuthLiveStateInvalidationEvent,
  type ApplicationAuthLiveStateInvalidationBus,
} from "../events/application-auth/index.js";

type DrizzleConnection = any;

const sharedAuthSchema = {
  twoFactor,
  session,
  account,
  verification,
  jwks,
  oauthClient: applicationOauthClient,
  oauthRefreshToken: applicationOauthRefreshToken,
  oauthAccessToken: applicationOauthAccessToken,
  oauthConsent: applicationOauthConsent,
  oauthResource: applicationOauthResource,
  oauthClientResource: applicationOauthClientResource,
};

type AuthModelName = keyof typeof sharedAuthSchema | "user";

const IMMUTABLE_OAUTH_CLIENT_FIELDS = new Set([
  "applicationId",
  "clientId",
  "grantTypes",
  "responseTypes",
  "requirePKCE",
  "resourceAudience",
  "protocolPolicyVersion",
  "enableEndSession",
  "metadata",
]);

/** The factory coerces date strings before calling the custom adapter. Decide
 * which fields are writable at the operation boundary, while the patch still
 * describes the caller's intent. A session renewal is a dedicated expiry patch.
 * A metadata patch never owns the deadline, even when it echoes a prior read. */
function withWriteIntent(adapter: ReturnType<CoreDBAdapterInstance<CoreBetterAuthOptions>>) {
  function patch(model: string, fields: Record<string, unknown>) {
    const data = { ...fields };
    delete data.createdAt;
    if (
      model === "session" &&
      Object.keys(fields).some((key) => key !== "expiresAt" && key !== "updatedAt")
    ) {
      delete data.expiresAt;
    }
    if (model === "account") {
      if (!("accessToken" in data)) {
        delete data.accessTokenExpiresAt;
      }
      if (!("refreshToken" in data)) {
        delete data.refreshTokenExpiresAt;
      }
    }
    return data;
  }
  const scoped: typeof adapter = {
    ...adapter,
    update: (args) => adapter.update({ ...args, update: patch(args.model, args.update) }),
    updateMany: (args) => adapter.updateMany({ ...args, update: patch(args.model, args.update) }),
    incrementOne: (args) =>
      adapter.incrementOne({ ...args, set: args.set && patch(args.model, args.set) }),
  };
  return scoped;
}

/**
 * A Better Auth Drizzle adapter whose raw persistence operations are scoped.
 *
 * Scoping below createAdapterFactory is important: Better Auth's fallback joins
 * call the raw CustomAdapter directly. Keeping the boundary here guarantees
 * that user -> account joins cannot load credentials from another application.
 */
export function createScopedDrizzleAdapter(
  db: Database,
  scope: AuthRealm,
  security: {
    keyring: ApplicationAuthKeyring;
    secretKeyVersion?: number;
    configurationRevision?: number;
    requireMfa?: boolean;
    emailVerificationRequired: boolean;
    signInProviders: ReadonlySet<string>;
    liveStateInvalidation?: ApplicationAuthLiveStateInvalidationBus;
    applicationUserLifecycle?: Pick<ApplicationUserLifecyclePort, "projectionChanged">;
  },
): DBAdapterInstance<BetterAuthOptions> {
  if (scope.kind === "application") {
    assertApplicationId(scope.applicationId);
  }
  if (!scope.id || !security.keyring) {
    throw new BetterAuthError("A resolved realm and keyring are required");
  }
  const transactions = iamTransactions(db);
  let lazyOptions: CoreBetterAuthOptions | undefined;
  const baseConfig: Omit<AdapterFactoryConfig, "transaction"> = {
    adapterId: "zaytra-scoped-drizzle",
    adapterName: "Zaytra Scoped Drizzle Adapter",
    usePlural: false,
    debugLogs: false,
    supportsUUIDs: true,
    supportsJSON: true,
    supportsArrays: true,
    supportsDates: false,
    customTransformInput: ({ data, fieldAttributes }) => {
      if (fieldAttributes.type !== "date" || data == null) {
        return data;
      }
      const normalize = (value: unknown) =>
        isDate(value) ? fromEpochMilliseconds(value.getTime()) : instant(value);
      return Array.isArray(data) ? data.map(normalize) : normalize(data);
    },
  };

  const createCustomAdapter = createScopedCustomAdapter(
    db,
    scope,
    security.keyring,
    security.secretKeyVersion ?? security.keyring.activeVersion,
    security.emailVerificationRequired,
    security.signInProviders,
    security.liveStateInvalidation,
    security.configurationRevision,
    security.requireMfa,
    security.applicationUserLifecycle,
  );
  const adapterFactory = createAdapterFactory<CoreBetterAuthOptions>({
    config: {
      ...baseConfig,
      transaction: (callback) =>
        transactions.run(async () => {
          assertExchangeOpen(scope.id);
          if (!lazyOptions) {
            throw new Error("Better Auth adapter is not initialized");
          }

          const transactionAdapter = createAdapterFactory<CoreBetterAuthOptions>({
            config: {
              ...baseConfig,
              transaction: false,
            },
            adapter: createCustomAdapter,
          })(lazyOptions);

          const result = await callback(withWriteIntent(transactionAdapter));
          assertAuthEffectsRecorded();
          return result;
        }),
    },
    adapter: createCustomAdapter,
  });

  const instance: CoreDBAdapterInstance<CoreBetterAuthOptions> = (options) => {
    if (options.advanced?.database?.joins) {
      throw new BetterAuthError("Zaytra scoped auth does not support Better Auth native joins");
    }

    lazyOptions = options;
    return withWriteIntent(adapterFactory(options));
  };

  return instance as unknown as DBAdapterInstance<BetterAuthOptions>;
}

function createScopedCustomAdapter(
  db: Database,
  scope: AuthRealm,
  keyring: ApplicationAuthKeyring,
  secretKeyVersion: number,
  emailVerificationRequired: boolean,
  signInProviders: ReadonlySet<string>,
  liveStateInvalidation?: ApplicationAuthLiveStateInvalidationBus,
  configurationRevision?: number,
  requireMfa = false,
  applicationUserLifecycle?: Pick<ApplicationUserLifecyclePort, "projectionChanged">,
): AdapterFactoryCustomizeAdapterCreator {
  const users = new AuthUserRepository(db, scope);
  const transactions = iamTransactions(db);
  const write = <T>(fn: () => Promise<T>) => {
    assertExchangeOpen(scope.id);
    return transactions.run(fn);
  };
  /** Publish the projection changes that the write observed in the stored rows, once it commits. */
  const writeObserved = async <T>(
    fn: (observe: (change: ProjectionChange) => void) => Promise<T>,
  ): Promise<T> => {
    let changes: ProjectionChange[] = [];
    const result = await write(() => {
      changes = [];
      return fn((change) => changes.push(change));
    });
    if (scope.kind === "application" && applicationUserLifecycle && changes.length > 0) {
      const { applicationId, organizationId } = scope;
      await queueAfterTransactionHook(async () => {
        for (const { userId, changedFields, updatedAt } of changes) {
          await applicationUserLifecycle.projectionChanged({
            applicationId,
            organizationId,
            applicationUserId: userId,
            changedFields,
            updatedAt,
          });
        }
      });
    }
    return result;
  };
  const connection = (): DrizzleConnection => {
    assertExchangeOpen(scope.id);
    return transactions.getConnection();
  };
  const realmId = scope.id;
  const otpContext = (id: string) => authPayloadContext("phone-otp", realmId, id);
  return ({ getDefaultModelName, getFieldName }): CustomAdapter => {
    const schema = {
      ...sharedAuthSchema,
      user: scope.kind === "platform" ? user : applicationUser,
    };

    const getSchemaModel = (model: string): Record<string, any> => {
      const defaultModel = getDefaultModelName(model) as AuthModelName;
      if (
        (defaultModel === "oauthRefreshToken" || defaultModel === "oauthAccessToken") &&
        exchangeRequest(realmId)
      ) {
        throw new BetterAuthError("Provider token storage must be isolated during exchange");
      }
      if (defaultModel === "twoFactor" && scope.kind !== "platform") {
        throw new BetterAuthError("Platform factor required");
      }
      const schemaModel = schema[defaultModel];
      if (!schemaModel) {
        throw new BetterAuthError(`The model "${model}" was not found in the IAM auth schema`);
      }
      return schemaModel as unknown as Record<string, any>;
    };

    const isUser = (model: string) => getDefaultModelName(model) === "user";

    const isJwksModel = (model: string): boolean => getDefaultModelName(model) === "jwks";

    const isOauthClientModel = (model: string): boolean =>
      getDefaultModelName(model) === "oauthClient";

    const scopeData = (
      model: string,
      data: unknown,
      operation: "create" | "update",
    ): Record<string, any> => {
      const { applicationId, ...record } = data as Record<string, any>;
      if (
        isOauthClientModel(model) &&
        ("clientSecret" in record ||
          "previousClientSecret" in record ||
          "previousClientSecretExpiresAt" in record)
      ) {
        throw new BetterAuthError("OAuth secret projections are read only");
      }
      if (
        "realmId" in record ||
        "realm_id" in record ||
        "operatorSession" in record ||
        "operatorEpoch" in record ||
        "factorState" in record ||
        "factor_state" in record ||
        (applicationId !== undefined &&
          (scope.kind !== "application" || applicationId !== scope.applicationId))
      ) {
        throw new BetterAuthError("Cross-Realm auth input is forbidden");
      }
      if (
        operation === "update" &&
        (record.id !== undefined ||
          record.userId !== undefined ||
          record.clientId !== undefined ||
          record.sessionId !== undefined ||
          record.grantId !== undefined ||
          record.predecessorId !== undefined)
      ) {
        throw new BetterAuthError("Authentication ownership is immutable");
      }

      if (operation === "update") {
        if (
          isOauthClientModel(model) &&
          Object.keys(record).some((field) => IMMUTABLE_OAUTH_CLIENT_FIELDS.has(field))
        ) {
          throw new BetterAuthError("OAuth client protocol policy fields are immutable");
        }
        return record;
      }
      if (getDefaultModelName(model) === "session") {
        return {
          ...record,
          realmId,
          operatorSession: scope.kind === "platform" && scope.mode === "OPERATOR",
        };
      }
      if (!isOauthClientModel(model)) {
        return { ...record, realmId };
      }

      if (scope.kind === "platform") {
        throw new BetterAuthError("Only bootstrap may create the Admin client");
      }
      const resource = createApplicationResource(scope.applicationId);
      if (record.resourceAudience !== undefined && record.resourceAudience !== resource) {
        throw new BetterAuthError("OAuth client resource is owned by the application realm");
      }
      if (
        record.grantTypes !== undefined &&
        !hasExactStringValues(record.grantTypes, APPLICATION_OAUTH_GRANT_TYPES)
      ) {
        throw new BetterAuthError("OAuth client grant types violate protocol policy v1");
      }
      if (
        record.responseTypes !== undefined &&
        !hasExactStringValues(record.responseTypes, APPLICATION_OAUTH_RESPONSE_TYPES)
      ) {
        throw new BetterAuthError("OAuth client response types violate protocol policy v1");
      }
      if (record.requirePKCE !== undefined && record.requirePKCE !== true) {
        throw new BetterAuthError("OAuth clients must require PKCE");
      }
      if (
        record.protocolPolicyVersion !== undefined &&
        record.protocolPolicyVersion !== APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION
      ) {
        throw new BetterAuthError("OAuth client protocol policy version is invalid");
      }
      if (typeof record.clientId !== "string" || !record.clientId) {
        throw new BetterAuthError("OAuth client id is required");
      }

      return {
        ...record,
        realmId,
        resourceAudience: resource,
        enableEndSession: true,
        grantTypes: [...APPLICATION_OAUTH_GRANT_TYPES],
        responseTypes: [...APPLICATION_OAUTH_RESPONSE_TYPES],
        requirePKCE: true,
        protocolPolicyVersion: APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
        metadata: createApplicationOAuthClientPolicyMetadata({
          applicationId: scope.applicationId,
          clientId: record.clientId,
          resource,
          metadata: record.metadata,
        }),
      };
    };

    const encryptJwksPrivateKey = (
      model: string,
      data: Record<string, any>,
      rowId?: string,
    ): Record<string, any> => {
      if (!isJwksModel(model) || data.privateKey === undefined) {
        return data;
      }
      const id = rowId ?? data.id;
      if (typeof id !== "string" || !id) {
        throw new BetterAuthError("Realm JWKS private key encryption requires a row id");
      }
      if (typeof data.privateKey !== "string" || !data.privateKey) {
        throw new BetterAuthError("Realm JWKS private key is invalid");
      }
      return {
        ...data,
        privateKey: keyring.encrypt(
          data.privateKey,
          {
            realmId,
            model: "jwks",
            rowId: id,
            field: "privateKey",
          },
          secretKeyVersion,
        ),
        privateKeyKeyVersion: secretKeyVersion,
      };
    };

    const toProviderClient = <T>(model: string, data: T | null): T | null => {
      if (!data || !isOauthClientModel(model)) {
        return data;
      }
      const record = data as Record<string, unknown>;
      const result = { ...record };
      delete result.previousClientSecret;
      delete result.previousClientSecretExpiresAt;
      return result as T;
    };

    const decodeRecord = <T>(model: string, data: T | null): T | null => {
      if (data && getDefaultModelName(model) === "verification") {
        const row = data as Record<string, any>;
        if (row.purpose === "phone_otp" && row.value !== undefined) {
          return { ...data, value: keyring.decrypt(row.value, otpContext(row.id)) };
        }
      }
      if (data && scope.kind === "application" && getDefaultModelName(model) === "session") {
        return { ...data, applicationId: scope.applicationId };
      }
      if (!data || !isJwksModel(model)) {
        return data;
      }
      const record = data as Record<string, any>;
      if (record.privateKey === undefined) {
        return data;
      }
      if (
        typeof record.id !== "string" ||
        typeof record.privateKey !== "string" ||
        typeof record.privateKeyKeyVersion !== "number"
      ) {
        throw new BetterAuthError("Realm JWKS encrypted record is incomplete");
      }
      if (keyring.getEnvelopeKeyVersion(record.privateKey) !== record.privateKeyKeyVersion) {
        throw new BetterAuthError("Realm JWKS private key version mismatch");
      }
      return {
        ...record,
        privateKey: keyring.decrypt(record.privateKey, {
          realmId,
          model: "jwks",
          rowId: record.id,
          field: "privateKey",
        }),
      } as T;
    };

    const getColumn = (schemaModel: Record<string, any>, model: string, field: string) => {
      const fieldName = getFieldName({ model, field });
      const column = schemaModel[fieldName];
      if (!is(column, Column)) {
        throw new BetterAuthError(
          `The field "${field}" does not exist in the schema for model "${model}"`,
        );
      }
      return column;
    };

    const realmCondition = (schemaModel: Record<string, any>) => {
      if (scope.kind === "platform") {
        return and(eq(schemaModel.realmId, realmId), eq(schemaModel.realmId, platformRealmId))!;
      }
      const activeRealms = connection()
        .select({ id: applicationAuthConfiguration.realmId })
        .from(application)
        .innerJoin(organization, eq(organization.id, application.organizationId))
        .innerJoin(
          applicationAuthConfiguration,
          eq(applicationAuthConfiguration.applicationId, application.id),
        )
        .where(
          and(
            eq(application.id, scope.applicationId),
            eq(application.organizationId, scope.organizationId),
            eq(applicationAuthConfiguration.realmId, realmId),
            isNull(application.deletedAt),
            readyOrganization,
            eq(applicationAuthConfiguration.realmEnabled, true),
          ),
        );
      return and(eq(schemaModel.realmId, realmId), inArray(schemaModel.realmId, activeRealms))!;
    };

    const getRealmConditions = (model: string, schemaModel: Record<string, any>) => {
      const conditions = [realmCondition(schemaModel)];
      const name = getDefaultModelName(model);
      if (name === "session") {
        const operator = scope.kind === "platform" && scope.mode === "OPERATOR";
        conditions.push(eq(schemaModel.operatorSession, operator));
        if (operator) {
          conditions.push(operatorAssigned(schemaModel.userId, schemaModel.operatorEpoch));
        }
      }
      if (scope.kind === "platform") {
        const { clientId, resource } = platformBinding(scope);
        if (
          ["oauthRefreshToken", "oauthAccessToken", "oauthConsent", "oauthClientResource"].includes(
            name,
          )
        ) {
          conditions.push(eq(schemaModel.clientId, clientId));
        }
        if (name === "oauthResource") {
          conditions.push(eq(schemaModel.identifier, resource));
        }
        if (name === "oauthClientResource") {
          conditions.push(eq(schemaModel.resourceId, resource));
        }
      }
      if (getDefaultModelName(model) === "verification") {
        conditions.push(sql`(${verification.purpose} IS DISTINCT FROM 'recovery' OR
            ${liveRecoveryRecipient()})`);
      }

      if (isUser(model)) {
        conditions.push(eq(schemaModel.status, "active"));
      }
      if (isOauthClientModel(model)) {
        conditions.push(eq(schemaModel.disabled, false), isNull(schemaModel.deletedAt));
        if (scope.kind === "platform") {
          conditions.push(
            eq(schemaModel.clientId, platformBinding(scope).clientId),
            eq(schemaModel.resourceAudience, platformBinding(scope).resource),
          );
        }
      }

      return conditions;
    };

    const assertWriteAllowed = async (
      model: string,
      values: Record<string, any>,
      operation: "create" | "update",
    ): Promise<void> => {
      const [active] = await connection()
        .select({ id: authRealm.id })
        .from(authRealm)
        .where(
          and(
            eq(authRealm.id, realmId),
            eq(authRealm.enabled, true),
            realmCondition({ realmId: authRealm.id }),
            configurationRevision === undefined
              ? undefined
              : eq(authRealm.revision, configurationRevision),
          ),
        )
        .limit(1)
        .for("share");
      if (!active) {
        throw new BetterAuthError("Authentication realm is not active");
      }
      const defaultModel = getDefaultModelName(model) as AuthModelName;
      if (
        operation === "create" &&
        ["oauthRefreshToken", "oauthAccessToken", "oauthConsent"].includes(defaultModel) &&
        typeof values.userId !== "string"
      ) {
        throw new BetterAuthError("Application OAuth v1 models require an application user");
      }
      const assertActiveUser = async (userId: string): Promise<void> => {
        const [owner] = await connection()
          .select({
            twoFactorEnabled: authUser.twoFactorEnabled,
            credentialsVersion: authUser.credentialsVersion,
            email: authUser.email,
            phoneNumber: authUser.phoneNumber,
            emailVerified: authUser.emailVerified,
            syntheticEmail: authUser.syntheticEmail,
            phoneNumberVerified: authUser.phoneNumberVerified,
          })
          .from(authUser)
          .where(
            and(
              eq(authUser.realmId, realmId),
              eq(authUser.id, userId),
              eq(authUser.status, "active"),
            ),
          )
          .for("share");
        if (!owner) {
          throw new BetterAuthError("Active scoped identity required");
        }
        if (defaultModel !== "session" || operation !== "create") {
          return;
        }
        const login = await credentialOperation(realmId);
        // The plugin challenges password sign-in only. Other login channels
        // cannot create a session for an enrolled platform identity.
        if (
          scope.kind === "platform" &&
          owner.twoFactorEnabled &&
          login?.kind !== "passwordLogin" &&
          login?.kind !== "factorLogin"
        ) {
          throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
        }
        // The same plugin endpoint rotates the setup session on confirmation.
        // Every other factor session must consume a current password challenge.
        if (
          login?.kind === "factorLogin" &&
          login.enrolledUserId !== userId &&
          (!owner.twoFactorEnabled ||
            login.consumed?.userId !== userId ||
            login.consumed.version !== owner.credentialsVersion)
        ) {
          throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
        }
        if (login?.kind === "passwordLogin") {
          const seen = login.owner;
          if (
            !seen ||
            seen.userId !== userId ||
            seen.version !== owner.credentialsVersion ||
            seen.email !== owner.email ||
            !seen.credentialId
          ) {
            throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
          }
          const [current] = await connection()
            .select({ id: account.id })
            .from(account)
            .where(
              and(
                eq(account.realmId, realmId),
                eq(account.id, seen.credentialId),
                eq(account.userId, userId),
                eq(account.providerId, "credential"),
                isNotNull(account.password),
              ),
            )
            .for("share");
          if (!current) {
            throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
          }
        }
        if (login?.kind === "verifyOtp") {
          const proof = login.consumed;
          const address = login.otp;
          if (
            !proof ||
            proof.userId !== userId ||
            proof.version !== owner.credentialsVersion ||
            !address ||
            address.address !== (address.purpose === "email_otp" ? owner.email : owner.phoneNumber)
          ) {
            throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
          }
        }
        if (scope.kind === "platform") {
          // A verified enrollment, password, or setup-session rotation is not
          // evidence of this sign-in. Only a consumed provider challenge is.
          if (login?.kind === "factorLogin" && login.enrolledUserId !== userId) {
            values.factorState = "verified";
          } else if (requireMfa) {
            if (login?.kind !== "passwordLogin" && login?.enrolledUserId !== userId) {
              throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
            }
            values.factorState = "setup";
            const limit = fromEpochMilliseconds(Date.now() + 300_000);
            if (instant(values.expiresAt) > limit) {
              values.expiresAt = limit;
            }
          }
        }
        if (scope.kind === "platform" && scope.mode === "OPERATOR") {
          const assignment = await connection().execute(sql`SELECT 1 FROM iam.operator_assignment
            WHERE user_id = ${userId} AND (expires_at IS NULL OR expires_at > clock_timestamp())
            FOR SHARE`);
          if (!owner.emailVerified || owner.syntheticEmail || !assignment.rows.length) {
            throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
          }
        }
        const phoneOnly =
          scope.kind === "application" && owner.syntheticEmail && owner.phoneNumberVerified;
        if (emailVerificationRequired && !owner.emailVerified && !phoneOnly) {
          throw APIError.from("FORBIDDEN", BASE_ERROR_CODES.EMAIL_NOT_VERIFIED);
        }
      };
      const assertActiveClient = async (clientId: string): Promise<void> => {
        const [activeClient] = await connection()
          .select({ id: applicationOauthClient.id })
          .from(applicationOauthClient)
          .where(
            and(
              eq(applicationOauthClient.realmId, realmId),
              eq(applicationOauthClient.clientId, clientId),
              scope.kind === "platform"
                ? eq(applicationOauthClient.clientId, platformBinding(scope).clientId)
                : undefined,
              eq(applicationOauthClient.disabled, false),
              isNull(applicationOauthClient.deletedAt),
            ),
          )
          .limit(1);
        if (!activeClient) {
          throw new BetterAuthError("Application OAuth model requires an active scoped client");
        }
      };
      const assertSession = async (sessionId: string): Promise<void> => {
        const [sessionRecord] = await connection()
          .select({ id: session.id })
          .from(session)
          .where(
            and(
              eq(session.realmId, realmId),
              eq(session.id, sessionId),
              eq(session.operatorSession, scope.kind === "platform" && scope.mode === "OPERATOR"),
            ),
          )
          .limit(1);
        if (!sessionRecord) {
          throw new BetterAuthError("Application OAuth model requires a scoped session");
        }
      };
      const assertRefreshToken = async (refreshTokenId: string): Promise<void> => {
        const [refreshToken] = await connection()
          .select({ id: applicationOauthRefreshToken.id })
          .from(applicationOauthRefreshToken)
          .where(
            and(
              eq(applicationOauthRefreshToken.realmId, realmId),
              eq(applicationOauthRefreshToken.id, refreshTokenId),
              scope.kind === "platform"
                ? eq(applicationOauthRefreshToken.clientId, platformBinding(scope).clientId)
                : undefined,
            ),
          )
          .limit(1);
        if (!refreshToken) {
          throw new BetterAuthError(
            "Application OAuth access token requires a scoped refresh token",
          );
        }
      };

      if (
        [
          "account",
          "twoFactor",
          "session",
          "oauthClient",
          "oauthRefreshToken",
          "oauthAccessToken",
          "oauthConsent",
        ].includes(defaultModel) &&
        typeof values.userId === "string"
      ) {
        await assertActiveUser(values.userId);
      }

      if (defaultModel === "oauthClient") {
        if (
          scope.kind === "platform" ||
          (operation === "create" &&
            values.resourceAudience !== createApplicationResource(scope.applicationId))
        ) {
          throw new BetterAuthError("OAuth client resource does not match its application realm");
        }
        return;
      }

      if (
        ["oauthRefreshToken", "oauthAccessToken", "oauthConsent"].includes(defaultModel) &&
        typeof values.clientId === "string"
      ) {
        await assertActiveClient(values.clientId);
      }
      if (
        (defaultModel === "oauthRefreshToken" || defaultModel === "oauthAccessToken") &&
        typeof values.sessionId === "string"
      ) {
        await assertSession(values.sessionId);
      }
      if (defaultModel === "oauthAccessToken" && typeof values.refreshId === "string") {
        await assertRefreshToken(values.refreshId);
      }
    };

    const literal = (value: unknown) => String(value).replace(/[\\%_]/g, "\\$&");
    const convertCondition = (
      schemaModel: Record<string, any>,
      model: string,
      item: CleanedWhere,
    ) => {
      const column = getColumn(schemaModel, model, item.field);
      const insensitive =
        item.mode === "insensitive" &&
        (typeof item.value === "string" ||
          (Array.isArray(item.value) && item.value.every((value) => typeof value === "string")));

      switch (item.operator) {
        case "in":
          if (!Array.isArray(item.value)) {
            throw new BetterAuthError(
              `The value for "${item.field}" must be an array for the in operator`,
            );
          }
          if (insensitive) {
            if (item.value.length === 0) {
              return sql`false`;
            }
            return sql`LOWER(${column}) IN (${sql.join(
              item.value.map((value) => sql`LOWER(${value})`),
              sql`, `,
            )})`;
          }
          return inArray(column, item.value);
        case "not_in":
          if (!Array.isArray(item.value)) {
            throw new BetterAuthError(
              `The value for "${item.field}" must be an array for the not_in operator`,
            );
          }
          if (insensitive) {
            if (item.value.length === 0) {
              return sql`true`;
            }
            return sql`LOWER(${column}) NOT IN (${sql.join(
              item.value.map((value) => sql`LOWER(${value})`),
              sql`, `,
            )})`;
          }
          return notInArray(column, item.value);
        case "contains":
          return insensitive
            ? ilike(column, `%${literal(item.value)}%`)
            : like(column, `%${literal(item.value)}%`);
        case "starts_with":
          return insensitive
            ? ilike(column, `${literal(item.value)}%`)
            : like(column, `${literal(item.value)}%`);
        case "ends_with":
          return insensitive
            ? ilike(column, `%${literal(item.value)}`)
            : like(column, `%${literal(item.value)}`);
        case "lt":
          return lt(column, item.value);
        case "lte":
          return lte(column, item.value);
        case "gt":
          return gt(column, item.value);
        case "gte":
          return gte(column, item.value);
        case "ne":
          if (item.value === null) {
            return isNotNull(column);
          }
          return insensitive && typeof item.value === "string"
            ? sql`LOWER(${column}) <> LOWER(${item.value})`
            : ne(column, item.value);
        case "eq":
          if (item.value === null) {
            return isNull(column);
          }
          return insensitive && typeof item.value === "string"
            ? sql`LOWER(${column}) = LOWER(${item.value})`
            : eq(column, item.value);
        default:
          throw new BetterAuthError("Unsupported IAM filter operator");
      }
    };

    const convertWhere = (model: string, where: CleanedWhere[] | undefined) => {
      const schemaModel = getSchemaModel(model);
      const scopedWhere = where ?? [];
      const realmConditions = getRealmConditions(model, schemaModel);

      // Match Better Auth predicates without letting OR escape the Realm.
      const predicates = scopedWhere.map((item) => convertCondition(schemaModel, model, item));
      const whereClause = predicates.reduce<ReturnType<typeof and>>((previous, current, i) => {
        if (i === 0) {
          return current;
        }
        return scopedWhere[i]?.connector === "OR" ? or(previous, current) : and(previous, current);
      }, undefined);

      if (whereClause && realmConditions.length) {
        return [and(whereClause, ...realmConditions)];
      }
      if (whereClause) {
        return [whereClause];
      }
      if (realmConditions.length) {
        return [and(...realmConditions)];
      }
      return [];
    };

    const createSelection = (
      schemaModel: Record<string, any>,
      model: string,
      fields: string[] | undefined,
      operation?: CredentialOperation,
    ) => {
      if (!fields?.length) {
        return undefined;
      }
      const selection = fields.reduce<Record<string, any>>((result, field) => {
        const fieldName = getFieldName({ model, field });
        result[fieldName] = getColumn(schemaModel, model, field);
        return result;
      }, {});
      if (isJwksModel(model) && Object.prototype.hasOwnProperty.call(selection, "privateKey")) {
        selection.id = schemaModel.id;
        selection.privateKeyKeyVersion = schemaModel.privateKeyKeyVersion;
      }
      if (getDefaultModelName(model) === "verification" && selection.value) {
        selection.id = schemaModel.id;
        selection.purpose = schemaModel.purpose;
      }
      if (getDefaultModelName(model) === "account" && operation?.kind === "passwordLogin") {
        selection.id = schemaModel.id;
        selection.userId = schemaModel.userId;
        selection.providerId = schemaModel.providerId;
      }
      if (
        isUser(model) &&
        (operation?.kind === "passwordLogin" || operation?.kind === "requestReset")
      ) {
        selection.email = schemaModel.email;
        selection.id = schemaModel.id;
        selection.credentialsVersion = schemaModel.credentialsVersion;
      }
      return selection;
    };

    const ensureNoNativeJoin = (join: unknown): void => {
      if (join && Object.keys(join as object).length > 0) {
        throw new BetterAuthError("Native joins are disabled for Zaytra scoped auth");
      }
    };

    // Better Auth checks the list of accounts before it calls delete. Serialize removals
    // on just this identity and re-check the remaining enabled methods under the lock.
    const unlinkAccount = (model: string, where: CleanedWhere[]) =>
      write(async () => {
        const match = convertWhere(model, where)[0];
        const target = connection().select({ userId: account.userId }).from(account).where(match);
        const [owner] = await connection()
          .select({ id: authUser.id })
          .from(authUser)
          .where(
            and(
              eq(authUser.realmId, realmId),
              eq(authUser.status, "active"),
              inArray(authUser.id, target),
            ),
          )
          .for("update");
        if (!owner) {
          throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.ACCOUNT_NOT_FOUND);
        }
        const current = and(eq(account.realmId, realmId), eq(account.userId, owner.id));
        const removed = await connection()
          .delete(account)
          .where(and(current, match))
          .returning({ id: account.id });
        if (removed.length !== 1) {
          throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.ACCOUNT_NOT_FOUND);
        }
        const [usable] = await connection()
          .select({ id: account.id })
          .from(account)
          .where(
            and(
              current,
              inArray(account.providerId, [...signInProviders]),
              or(ne(account.providerId, "credential"), isNotNull(account.password)),
            ),
          )
          .limit(1);
        if (!usable) {
          throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.FAILED_TO_UNLINK_LAST_ACCOUNT);
        }
        await recordAuthEffect(transactions.getConnection(), realmId, "account_detached", owner.id);
      });

    const publishSessionInvalidations = async (
      sessions: Array<{ id: string; userId: string }>,
    ): Promise<void> => {
      const counts = new Map<string, number>();
      for (const row of sessions) {
        counts.set(row.userId, (counts.get(row.userId) ?? 0) + 1);
      }
      for (const [userId, count] of counts) {
        await recordAuthEffect(transactions.getConnection(), realmId, "sessions_closed", userId, {
          affected: count,
        });
      }
      if (scope.kind !== "application" || !liveStateInvalidation || sessions.length === 0) {
        return;
      }
      await queueAfterTransactionHook(async () => {
        await Promise.all(
          sessions.map((entry) =>
            liveStateInvalidation.publish(
              createApplicationAuthLiveStateInvalidationEvent({
                kind: "session",
                applicationId: scope.applicationId,
                userId: entry.userId,
                sessionId: entry.id,
              }),
            ),
          ),
        );
      });
    };

    const lockConsent = async (model: string, where: CleanedWhere[] | undefined) => {
      if (getDefaultModelName(model) !== "oauthConsent") {
        return;
      }
      await connection()
        .select({ id: applicationOauthConsent.id })
        .from(applicationOauthConsent)
        .where(...convertWhere(model, where))
        .orderBy(applicationOauthConsent.id)
        .for("update");
    };

    const deleteMatching = (model: string, where: CleanedWhere[] | undefined) =>
      write(async () => {
        const schemaModel = getSchemaModel(model);
        await lockConsent(model, where);
        let filter = and(...convertWhere(model, where));
        if (getDefaultModelName(model) === "session") {
          const only = where?.length === 1 ? where[0] : undefined;
          const allForUser =
            only?.field === "userId" && only.operator === "eq" && typeof only.value === "string"
              ? only.value
              : undefined;
          const operation = await credentialOperation(realmId);
          if (scope.kind === "platform" && operation?.kind === "reset") {
            // The recovered credential belongs to both Admin and Ops. Only the consumed
            // ticket's owner can be targeted by this realm-wide session deletion.
            if (!allForUser || operation.consumed?.userId !== allForUser) {
              throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
            }
            filter = and(realmCondition(schemaModel), eq(session.userId, allForUser));
          }
          const ids = await lockProviderSessions(connection(), realmId, filter, allForUser);
          if (!ids.length) {
            return 0;
          }
          const rows = await connection()
            .delete(session)
            .where(and(filter, inArray(session.id, ids)))
            .returning({ id: session.id, userId: session.userId });
          await publishSessionInvalidations(rows);
          return rows.length;
        }
        const rows = await connection()
          .delete(schemaModel)
          .where(filter)
          .returning({ id: getColumn(schemaModel, model, "id") });
        return rows.length;
      });

    const rememberCredential = (
      model: string,
      rows: Record<string, any>[],
      operation?: CredentialOperation,
    ) => {
      if (operation?.kind !== "passwordLogin" || getDefaultModelName(model) !== "account") {
        return;
      }
      const seen = operation.owner;
      const credential =
        seen && rows.find((row) => row.userId === seen.userId && row.providerId === "credential");
      if (seen && credential) {
        seen.credentialId = credential.id;
      }
    };

    const adapter = {
      async create({ model, data }) {
        return write(async () => {
          const schemaModel = getSchemaModel(model);
          // During factor changes Better Auth copies the old session fields.
          // Reapply ownership from the realm after checking the copied value.
          if (
            scope.kind === "platform" &&
            getDefaultModelName(model) === "session" &&
            (data as Record<string, unknown>).realmId === realmId
          ) {
            const intent = await credentialOperation(realmId);
            if (intent?.kind === "factorLogin" || intent?.kind === "factorDisable") {
              data = { ...data };
              const copied = data as Record<string, unknown>;
              delete copied.realmId;
              // Recompute these from the operation and current assignment on rotation.
              delete copied.factorState;
              delete copied.operatorSession;
              delete copied.operatorEpoch;
            }
          }
          const values = encryptJwksPrivateKey(model, scopeData(model, data, "create"));
          await assertWriteAllowed(model, values, "create");
          if (isUser(model)) {
            // Synthetic email is a property of a provider-created phone identity only.
            const synthetic =
              scope.kind === "application" &&
              values.phoneNumberVerified === true &&
              typeof values.phoneNumber === "string" &&
              typeof values.email === "string" &&
              values.email.endsWith("@phone.invalid");
            const created = await users.create({ ...values, syntheticEmail: synthetic });
            await recordAuthEffect(
              transactions.getConnection(),
              realmId,
              "identity_created",
              created.id,
            );
            const operation = await credentialOperation(realmId);
            const proof = operation?.consumed;
            if (proof && proof.userId === null) {
              proof.userId = created.id;
              proof.version = created.credentialsVersion;
            }
            return created as any;
          }
          if (["oauthRefreshToken", "oauthAccessToken"].includes(getDefaultModelName(model))) {
            throw new BetterAuthError("Only IAM can persist tokens");
          }
          const operation = await credentialOperation(realmId);
          if (
            getDefaultModelName(model) === "account" &&
            values.providerId === "credential" &&
            values.password &&
            operation?.kind === "reset"
          ) {
            // A reset may add the first password. UPDATEs already advance the version via the trigger.
            await transactions
              .getConnection()
              .update(authUser)
              .set({
                credentialsVersion: sql`${authUser.credentialsVersion}+1`,
                pendingEmail: null,
                updatedAt: sql`clock_timestamp()`,
              })
              .where(and(eq(authUser.id, values.userId), eq(authUser.realmId, realmId)));
          }
          const ticket = getDefaultModelName(model) === "verification";
          if (
            ticket &&
            scope.kind === "platform" &&
            operation?.kind === "passwordLogin" &&
            operation.owner &&
            values.value === operation.owner.userId
          ) {
            // Bind the provider challenge to the observed password revision.
            values.userId = operation.owner.userId;
            values.credentialsVersion = operation.owner.version;
          }
          const restoring =
            operation?.kind === "verifyOtp" && operation.consumed?.identifier === values.identifier;
          const otp =
            ticket && (operation?.kind === "issueOtp" || restoring) ? operation?.otp : undefined;
          if (otp) {
            const tx = transactions.getConnection();
            const [owner] = await tx
              .select({
                id: authUser.id,
                version: authUser.credentialsVersion,
                status: authUser.status,
              })
              .from(authUser)
              .where(
                and(
                  eq(authUser.realmId, realmId),
                  eq(
                    otp.purpose === "phone_otp" ? authUser.phoneNumber : authUser.email,
                    otp.address,
                  ),
                ),
              )
              .for("update");
            const previous = operation?.consumed;
            if (
              (owner && owner.status !== "active") ||
              (previous &&
                (previous.userId !== (owner?.id ?? null) ||
                  previous.version !== (owner?.version ?? null)))
            ) {
              throw new BetterAuthError("Stale OTP recipient");
            }
            // Serialize rotation and failed-attempt restoration, including first-time sign-ups.
            const recipient = JSON.stringify([realmId, otp.purpose, otp.address]);
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${recipient},0))`);
            if (!previous) {
              await tx
                .delete(verification)
                .where(
                  and(
                    eq(verification.realmId, realmId),
                    eq(verification.purpose, otp.purpose),
                    eq(verification.address, otp.address),
                  ),
                );
            }
            values.id = uuidv7();
            values.purpose = otp.purpose;
            values.address = otp.address;
            if (owner) {
              Object.assign(values, {
                userId: owner.id,
                credentialsVersion: owner.version,
                address: otp.address,
              });
            }
            if (otp.purpose === "phone_otp") {
              values.value = keyring.encrypt(values.value, otpContext(values.id), secretKeyVersion);
            }
          }
          if (ticket && operation?.kind === "requestReset") {
            if (typeof values.value !== "string" || !values.value.trim()) {
              throw new BetterAuthError("A recovery ticket requires a recipient");
            }
            const [owner] = await transactions
              .getConnection()
              .select({
                address: authUser.email,
                credentialsVersion: authUser.credentialsVersion,
              })
              .from(authUser)
              .where(
                and(
                  eq(authUser.realmId, realmId),
                  eq(authUser.id, values.value),
                  eq(authUser.status, "active"),
                ),
              )
              .for("update");
            const seen = operation.owner;
            if (
              !owner ||
              !seen ||
              seen.userId !== values.value ||
              owner.address !== seen.email ||
              owner.credentialsVersion !== seen.version
            ) {
              throw new BetterAuthError("No active recovery recipient");
            }
            await transactions
              .getConnection()
              .delete(verification)
              .where(
                and(
                  eq(verification.realmId, realmId),
                  eq(verification.userId, values.value),
                  eq(verification.purpose, "recovery"),
                ),
              );
            Object.assign(values, owner, {
              purpose: "recovery",
              userId: values.value,
            });
          }
          const insert = connection().insert(schemaModel).values(values);
          const rows = await insert.returning();
          const created = rows[0];
          if (!created) {
            throw new BetterAuthError(`Failed to create auth model "${model}"`);
          }
          const name = getDefaultModelName(model);
          if (name === "session") {
            // This can be a provisional session that the factor plugin immediately removes.
            await recordAuthEffect(
              transactions.getConnection(),
              realmId,
              "session_created",
              created.userId,
            );
          } else if (name === "account") {
            await recordAuthEffect(
              transactions.getConnection(),
              realmId,
              "account_attached",
              created.userId,
            );
            if (operation?.kind === "reset") {
              await recordAuthEffect(
                transactions.getConnection(),
                realmId,
                "password_replaced",
                created.userId,
              );
            }
          }
          if (ticket && (operation?.kind === "requestReset" || operation?.kind === "issueOtp")) {
            recordProof(realmId, created.id);
          }
          return decodeRecord(model, created);
        });
      },

      async findOne({ model, where, select, join }) {
        ensureNoNativeJoin(join);
        const schemaModel = getSchemaModel(model);
        const operation = await credentialOperation(realmId);
        const selection = createSelection(schemaModel, model, select, operation);
        const rows = await connection()
          .select(selection)
          .from(schemaModel)
          .where(...convertWhere(model, where))
          .limit(1);
        if (
          (operation?.kind === "passwordLogin" || operation?.kind === "requestReset") &&
          isUser(model) &&
          rows[0] &&
          !operation.owner
        ) {
          operation.owner = {
            userId: rows[0].id,
            version: rows[0].credentialsVersion,
            email: rows[0].email,
          };
        }
        rememberCredential(model, rows, operation);
        return toProviderClient(model, decodeRecord(model, rows[0] ?? null));
      },

      async findMany({ model, where, select, sortBy, limit, offset, join }) {
        ensureNoNativeJoin(join);
        const schemaModel = getSchemaModel(model);
        const operation = await credentialOperation(realmId);
        const selection = createSelection(schemaModel, model, select, operation);
        let query = connection().select(selection).from(schemaModel);
        const clauses = convertWhere(model, where);
        if (clauses.length) {
          query = query.where(...clauses);
        }
        if (sortBy?.field) {
          const column = getColumn(schemaModel, model, sortBy.field);
          query = query.orderBy(sortBy.direction === "desc" ? desc(column) : asc(column));
        }
        if (typeof limit === "number") {
          query = query.limit(limit);
        }
        if (typeof offset === "number") {
          query = query.offset(offset);
        }
        const rows = await query;
        rememberCredential(model, rows, operation);
        return rows.map((row: Record<string, any>) =>
          toProviderClient(model, decodeRecord(model, row)),
        );
      },

      async count({ model, where }) {
        const schemaModel = getSchemaModel(model);
        const clauses = convertWhere(model, where);
        let query = connection().select({ value: count() }).from(schemaModel);
        if (clauses.length) {
          query = query.where(...clauses);
        }
        const rows = await query;
        return Number(rows[0]?.value ?? 0);
      },

      async update({ model, where, update }) {
        return writeObserved(async (observe) => {
          const schemaModel = getSchemaModel(model);
          const id = where.find(
            (condition) =>
              condition.field === "id" &&
              (condition.operator === "eq" || condition.operator === undefined) &&
              typeof condition.value === "string",
          )?.value as string | undefined;
          const values = encryptJwksPrivateKey(model, scopeData(model, update, "update"), id);
          await assertWriteAllowed(model, values, "update");
          let verificationId: string | undefined;
          if (getDefaultModelName(model) === "verification" && values.value !== undefined) {
            const [current] = await connection()
              .select({ id: verification.id, purpose: verification.purpose })
              .from(verification)
              .where(...convertWhere(model, where))
              .limit(1)
              .for("update");
            if (!current) {
              return null;
            }
            verificationId = current.id;
            if (current.purpose === "phone_otp") {
              values.value = keyring.encrypt(
                values.value,
                otpContext(current.id),
                secretKeyVersion,
              );
            }
          }
          if (isUser(model)) {
            const rows = await users.change(convertWhere(model, where)[0], values, false, observe);
            if (values.twoFactorEnabled === true && rows[0]) {
              const intent = await credentialOperation(realmId);
              if (intent?.kind === "factorLogin") {
                intent.enrolledUserId = rows[0].id;
              }
            }
            return (rows[0] ?? null) as any;
          }
          await lockConsent(model, where);
          const rows = await connection()
            .update(schemaModel)
            .set(values)
            .where(
              and(
                ...convertWhere(model, where),
                verificationId === undefined ? undefined : eq(verification.id, verificationId),
              ),
            )
            .returning();
          if (rows[0]) {
            const name = getDefaultModelName(model);
            if (name === "account" && values.password) {
              await recordAuthEffect(
                transactions.getConnection(),
                realmId,
                "password_replaced",
                rows[0].userId,
              );
            }
          }
          return decodeRecord(model, rows[0] ?? null);
        });
      },

      async updateMany({ model, where, update }) {
        return writeObserved(async (observe) => {
          const schemaModel = getSchemaModel(model);
          if (getDefaultModelName(model) === "verification" && update.value !== undefined) {
            throw new BetterAuthError("Bulk verification value updates are forbidden");
          }
          if (isJwksModel(model) && update.privateKey !== undefined) {
            throw new BetterAuthError("Bulk realm JWKS private key updates are forbidden");
          }
          const idColumn = getColumn(schemaModel, model, "id");
          const values = scopeData(model, update, "update");
          await assertWriteAllowed(model, values, "update");
          if (isUser(model)) {
            return (await users.change(convertWhere(model, where)[0], values, true, observe))
              .length;
          }
          await lockConsent(model, where);
          const rows = await connection()
            .update(schemaModel)
            .set(values)
            .where(...convertWhere(model, where))
            .returning(
              getDefaultModelName(model) === "account" && values.password
                ? { id: idColumn, userId: account.userId }
                : { id: idColumn },
            );
          for (const row of rows) {
            if (row.userId) {
              await recordAuthEffect(
                transactions.getConnection(),
                realmId,
                "password_replaced",
                row.userId,
              );
            }
          }
          return rows.length;
        });
      },

      async delete({ model, where }) {
        if (isUser(model)) {
          await users.change(convertWhere(model, where)[0], null, false);
          return;
        }
        if (
          getDefaultModelName(model) === "account" &&
          (await credentialOperation(realmId))?.kind === "unlink"
        ) {
          await unlinkAccount(model, where);
          return;
        }
        await deleteMatching(model, where);
      },

      async deleteMany({ model, where }) {
        if (isUser(model)) {
          return (await users.change(convertWhere(model, where)[0], null, true)).length;
        }
        return deleteMatching(model, where);
      },

      async consumeOne({ model, where }) {
        return write(async () => {
          if (isUser(model)) {
            return ((await users.change(convertWhere(model, where)[0], null, false))[0] ??
              null) as any;
          }
          const schemaModel = getSchemaModel(model);
          const idColumn = getColumn(schemaModel, model, "id");
          const operation = await credentialOperation(realmId);
          if (getDefaultModelName(model) === "verification" && operation?.kind === "reset") {
            // Better Auth deletes sessions before it updates the password. Lock the owner
            // before consuming the ticket so a concurrent sign-in cannot slip between those writes.
            const owner = connection()
              .select({ id: verification.userId })
              .from(verification)
              .where(and(eq(verification.purpose, "recovery"), ...convertWhere(model, where)))
              .limit(1);
            await connection()
              .select({ id: authUser.id })
              .from(authUser)
              .where(and(eq(authUser.realmId, realmId), inArray(authUser.id, owner)))
              .for("update");
          }
          const target = connection()
            .select({ id: idColumn })
            .from(schemaModel)
            .where(...convertWhere(model, where))
            .limit(1);
          const rows = await connection()
            .delete(schemaModel)
            .where(and(inArray(idColumn, target), ...convertWhere(model, where)))
            .returning();
          if (getDefaultModelName(model) === "verification" && rows[0]) {
            const row = rows[0];
            if (operation?.kind === "factorLogin" && row.userId) {
              // Provider identifiers are hashed. Only the challenge carries an owner,
              // while its separately consumed attempts counter is anonymous.
              if (
                operation.consumed ||
                row.purpose !== null ||
                row.value !== row.userId ||
                row.credentialsVersion === null
              ) {
                throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
              }
              operation.consumed = {
                userId: row.userId,
                version: row.credentialsVersion,
                identifier: row.identifier,
              };
            }
            if (operation?.kind === "verifyOtp") {
              if (
                !operation.otp ||
                row.purpose !== operation.otp.purpose ||
                row.address !== operation.otp.address ||
                operation.consumed
              ) {
                throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
              }
              operation.consumed = {
                userId: row.userId,
                version: row.credentialsVersion,
                identifier: row.identifier,
              };
            }
            if (operation?.kind === "reset") {
              if (row.purpose !== "recovery" || !row.userId || operation.consumed) {
                throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_TOKEN);
              }
              operation.consumed = {
                userId: row.userId,
                version: row.credentialsVersion,
                identifier: row.identifier,
              };
            }
          }
          if (getDefaultModelName(model) === "session") {
            await publishSessionInvalidations(rows);
          }
          return decodeRecord(model, rows[0] ?? null);
        });
      },

      async incrementOne({ model, where, increment, set }) {
        return write(async () => {
          const schemaModel = getSchemaModel(model);
          const idColumn = getColumn(schemaModel, model, "id");
          if (isUser(model)) {
            throw new BetterAuthError("Identity increments are unsupported");
          }
          const assignments: Record<string, unknown> = {};

          for (const [field, delta] of Object.entries(increment)) {
            const fieldName = getFieldName({ model, field });
            const column = getColumn(schemaModel, model, field);
            if (
              [
                "realmId",
                "applicationId",
                "id",
                "userId",
                "clientId",
                "sessionId",
                "grantId",
                "predecessorId",
              ].includes(fieldName)
            ) {
              throw new BetterAuthError("Immutable field");
            }
            assignments[fieldName] = sql`${column} + ${delta}`;
          }

          const scopedSet = scopeData(model, set ?? {}, "update");
          await assertWriteAllowed(model, scopedSet, "update");
          Object.assign(assignments, scopedSet);

          const target = connection()
            .select({ id: idColumn })
            .from(schemaModel)
            .where(...convertWhere(model, where))
            .limit(1);
          const rows = await connection()
            .update(schemaModel)
            .set(assignments)
            .where(and(inArray(idColumn, target), ...convertWhere(model, where)))
            .returning();
          // Better Auth removes a single recovery code with a compare-and-set.
          if (rows[0] && getDefaultModelName(model) === "twoFactor" && scopedSet.backupCodes) {
            await recordAuthEffect(
              transactions.getConnection(),
              realmId,
              "backup_consumed",
              rows[0].userId,
            );
          }
          return decodeRecord(model, rows[0] ?? null);
        });
      },

      options: {
        adapterId: "zaytra-scoped-drizzle",
      },
    } satisfies CustomAdapter;

    return adapter;
  };
}
