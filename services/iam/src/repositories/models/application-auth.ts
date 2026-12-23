import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { authRealm, authUser, applicationProfile, session } from "./auth.js";
import { application } from "./authorization.js";
export { applicationUser, type ApplicationUser } from "./auth.js";
import { iamSchema } from "./schema.js";

export type ApplicationUserStatus = "active" | "blocked";
export type ApplicationRegistrationMode = "open" | "disabled";
export type ApplicationOAuthClientEnvironment = "development" | "production";
export type ApplicationAuthorizationChannel = "headless";
export type ApplicationHeadlessSocialTicketKind = "launch" | "error";
export type ApplicationHeadlessAccountTicketKind = "launch" | "return";

const policyFields = () => ({
  resource: text("resource").notNull(),
  registrationMode: varchar("registration_mode", { length: 16 })
    .$type<ApplicationRegistrationMode>()
    .notNull()
    .default("disabled"),
  passwordSignUpEnabled: boolean("password_sign_up_enabled").notNull().default(false),
  passwordSignInEnabled: boolean("password_sign_in_enabled").notNull().default(false),
  passwordResetEnabled: boolean("password_reset_enabled").notNull().default(false),
  emailVerificationRequired: boolean("email_verification_required").notNull().default(true),
  emailOtpSignInEnabled: boolean("email_otp_sign_in_enabled").notNull().default(false),
  emailOtpSignUpEnabled: boolean("email_otp_sign_up_enabled").notNull().default(false),
  phoneOtpSignInEnabled: boolean("phone_otp_sign_in_enabled").notNull().default(false),
  phoneOtpSignUpEnabled: boolean("phone_otp_sign_up_enabled").notNull().default(false),
  accessTokenTtlSeconds: integer("access_token_ttl_seconds")
    .notNull()
    .default(15 * 60),
  idTokenTtlSeconds: integer("id_token_ttl_seconds")
    .notNull()
    .default(60 * 60),
  refreshTokenTtlSeconds: integer("refresh_token_ttl_seconds")
    .notNull()
    .default(30 * 24 * 60 * 60),
  sessionTtlSeconds: integer("session_ttl_seconds")
    .notNull()
    .default(30 * 24 * 60 * 60),
  secretKeyVersion: integer("secret_key_version").notNull(),
  defaultLocale: varchar("default_locale", { length: 35 }).notNull().default("en"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const authConfiguration = iamSchema.table(
  "auth_configuration",
  {
    realmId: uuid("realm_id")
      .primaryKey()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    ...policyFields(),
    resource: text("resource"),
  },
  (table) => [
    uniqueIndex("idx_application_auth_configuration_resource").on(table.resource),
    uniqueIndex("idx_application_auth_configuration_application_resource").on(
      table.realmId,
      table.resource,
    ),
    check(
      "application_auth_configuration_registration_mode_check",
      sql`${table.registrationMode} IN ('open', 'disabled')`,
    ),
    check(
      "application_auth_configuration_otp_flags_check",
      sql`NOT ${table.emailOtpSignUpEnabled} OR ${table.emailOtpSignInEnabled}`,
    ),
    check(
      "application_auth_configuration_phone_otp_flags_check",
      sql`NOT ${table.phoneOtpSignUpEnabled} OR ${table.phoneOtpSignInEnabled}`,
    ),
    check(
      "application_auth_configuration_access_ttl_check",
      sql`${table.accessTokenTtlSeconds} BETWEEN 300 AND 1800`,
    ),
    check(
      "application_auth_configuration_id_ttl_check",
      sql`${table.idTokenTtlSeconds} BETWEEN 300 AND 3600`,
    ),
    check(
      "application_auth_configuration_refresh_ttl_check",
      sql`${table.refreshTokenTtlSeconds} BETWEEN 86400 AND 2592000`,
    ),
    check(
      "application_auth_configuration_session_ttl_check",
      sql`${table.sessionTtlSeconds} BETWEEN 86400 AND 2592000`,
    ),
    check(
      "application_auth_configuration_secret_version_check",
      sql`${table.secretKeyVersion} > 0`,
    ),
  ],
);

export const applicationAuthConfiguration = iamSchema
  .view("application_policy", {
    applicationId: uuid("application_id").notNull(),
    realmId: uuid("realm_id").notNull(),
    revision: integer("revision").notNull(),
    realmEnabled: boolean("realm_enabled").notNull(),
    ...policyFields(),
  })
  .existing();
export type ApplicationAuthConfigurationRecord = typeof applicationAuthConfiguration.$inferSelect;
export type NewApplicationAuthConfigurationRecord = typeof authConfiguration.$inferInsert & {
  resource: string;
};

export const applicationAuthOrigin = iamSchema.table(
  "auth_origin",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_application_auth_origin_application_origin").on(table.realmId, table.origin),
    index("idx_application_auth_origin_application").on(table.realmId),
    check(
      "application_auth_origin_normalized_check",
      sql`${table.origin} ~ '^https://[^/?#@]+$' OR ${table.origin} ~ '^http://(localhost|127\\.0\\.0\\.1|\\[::1\\])(:[0-9]{1,5})?$'`,
    ),
  ],
);

export type ApplicationAuthOrigin = typeof applicationAuthOrigin.$inferSelect;
export type NewApplicationAuthOrigin = typeof applicationAuthOrigin.$inferInsert;

export const applicationAuthProvider = iamSchema.table(
  "auth_provider",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 64 }).notNull(),
    enabled: boolean("enabled").notNull().default(false),
    encryptedClientId: text("encrypted_client_id").notNull(),
    encryptedClientSecret: text("encrypted_client_secret").notNull(),
    secretKeyVersion: integer("secret_key_version").notNull(),
    scopesJson: jsonb("scopes_json")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").notNull(),
  },
  (table) => [
    uniqueIndex("idx_application_auth_provider_application_provider").on(
      table.realmId,
      table.provider,
    ),
    index("idx_application_auth_provider_application_enabled").on(table.realmId, table.enabled),
    check(
      "application_auth_provider_name_check",
      sql`${table.provider} ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'`,
    ),
    check(
      "application_auth_provider_ciphertext_check",
      sql`${table.encryptedClientId} LIKE 'iam-auth-keyring.v1.%' AND ${table.encryptedClientSecret} LIKE 'iam-auth-keyring.v1.%'`,
    ),
    check(
      "application_auth_provider_secret_version_check",
      sql`${table.secretKeyVersion} > 0 AND split_part(${table.encryptedClientId}, '.', 3) = ${table.secretKeyVersion}::text AND split_part(${table.encryptedClientSecret}, '.', 3) = ${table.secretKeyVersion}::text`,
    ),
    check(
      "application_auth_provider_scopes_check",
      sql`jsonb_typeof(${table.scopesJson}) = 'array'`,
    ),
  ],
);

export type ApplicationAuthProvider = typeof applicationAuthProvider.$inferSelect;
export type NewApplicationAuthProvider = typeof applicationAuthProvider.$inferInsert;

export const applicationAuthDeliveryProfile = iamSchema.table(
  "auth_delivery_profile",
  {
    realmId: uuid("realm_id")
      .primaryKey()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    transportProfile: varchar("transport_profile", { length: 128 }).notNull(),
    senderIdentity: varchar("sender_identity", { length: 320 }).notNull(),
    emailVerificationTemplateId: varchar("email_verification_template_id", {
      length: 128,
    }).notNull(),
    passwordResetTemplateId: varchar("password_reset_template_id", {
      length: 128,
    }).notNull(),
    emailOtpSignInTemplateId: varchar("email_otp_sign_in_template_id", {
      length: 128,
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").notNull(),
  },
  (table) => [
    check(
      "application_auth_delivery_templates_distinct_check",
      sql`${table.emailVerificationTemplateId} <> ${table.passwordResetTemplateId} AND ${table.emailVerificationTemplateId} <> ${table.emailOtpSignInTemplateId} AND ${table.passwordResetTemplateId} <> ${table.emailOtpSignInTemplateId}`,
    ),
  ],
);

export type ApplicationAuthDeliveryProfile = typeof applicationAuthDeliveryProfile.$inferSelect;
export type NewApplicationAuthDeliveryProfile = typeof applicationAuthDeliveryProfile.$inferInsert;

/** OAuth Provider 1.7.30 compatible client model plus IAM-owned policy fields. */
export const applicationOauthClient = iamSchema.table(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    clientSecret: text("client_secret"),
    /**
     * Hash of the secret replaced by the latest rotation. It stays valid until
     * `previousClientSecretExpiresAt` so the client application server can roll over.
     */
    previousClientSecret: text("previous_client_secret"),
    previousClientSecretExpiresAt: timestamp("previous_client_secret_expires_at", {
      withTimezone: true,
      mode: "string",
    }),
    disabled: boolean("disabled").notNull().default(false),
    enableEndSession: boolean("enable_end_session").notNull().default(true),
    skipConsent: boolean("skip_consent").notNull().default(true),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    userId: text("user_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method").notNull(),
    grantTypes: text("grant_types")
      .array()
      .notNull()
      .default(sql`ARRAY['authorization_code', 'refresh_token']::text[]`),
    responseTypes: text("response_types")
      .array()
      .notNull()
      .default(sql`ARRAY['code']::text[]`),
    public: boolean("public").notNull(),
    type: text("type"),
    clientDiscoveryId: text("client_discovery_id"),
    clientCredentialsScopes: text("client_credentials_scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").notNull().default(false),
    requirePKCE: boolean("require_pkce").notNull().default(true),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    resourceAudience: text("resource_audience").notNull(),
    protocolPolicyVersion: integer("protocol_policy_version").notNull().default(1),
    environment: varchar("environment", { length: 16 })
      .$type<ApplicationOAuthClientEnvironment>()
      .notNull(),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    revision: integer("revision").notNull().default(1),
    deletedAt: timestamp("deleted_at", {
      withTimezone: true,
      mode: "string",
    }),
  },
  (table) => [
    uniqueIndex("idx_application_oauth_client_client_id").on(table.clientId),
    uniqueIndex("idx_application_oauth_client_application_client_id").on(
      table.realmId,
      table.clientId,
    ),
    uniqueIndex("idx_application_oauth_client_application_id").on(table.realmId, table.id),
    index("idx_application_oauth_client_application_state").on(
      table.realmId,
      table.disabled,
      table.deletedAt,
    ),
    index("idx_application_oauth_client_application_user").on(table.realmId, table.userId),
    foreignKey({
      // Migration 0900 limits ON DELETE SET NULL to user_id. Drizzle cannot name a subset.
      name: "oauth_client_realm_id_user_id_fkey",
      columns: [table.realmId, table.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }),
    check(
      "application_oauth_client_environment_check",
      sql`${table.environment} IN ('development', 'production')`,
    ),
    check(
      "application_oauth_client_protocol_policy_check",
      sql`${table.protocolPolicyVersion} = 1 AND ${table.grantTypes} = ARRAY['authorization_code', 'refresh_token']::text[] AND ${table.responseTypes} = ARRAY['code']::text[] AND ${table.requirePKCE}`,
    ),
    uniqueIndex("oauth_client_realm_unique").on(table.realmId, table.resourceAudience),
    unique().on(table.realmId, table.clientId, table.resourceAudience),
    check(
      "oauth_client_web_check",
      sql`NOT ${table.public} AND ${table.clientSecret} IS NOT NULL AND ${table.tokenEndpointAuthMethod} = 'client_secret_basic' AND ${table.skipConsent} AND ${table.type} IS NOT DISTINCT FROM 'web'`,
    ),
    check("application_oauth_client_revision_check", sql`${table.revision} > 0`),
    check(
      "application_oauth_client_previous_secret_check",
      sql`(${table.previousClientSecret} IS NULL) = (${table.previousClientSecretExpiresAt} IS NULL) AND (${table.previousClientSecret} IS NULL OR NOT ${table.public})`,
    ),
  ],
);

export type ApplicationOauthClient = typeof applicationOauthClient.$inferSelect;
export type NewApplicationOauthClient = typeof applicationOauthClient.$inferInsert;

export const applicationOauthConsent = iamSchema.table(
  "oauth_consent",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    userId: text("user_id").notNull(),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.realmId, table.id, table.clientId, table.userId),
    uniqueIndex("idx_application_oauth_consent_application_id").on(table.realmId, table.id),
    index("idx_application_oauth_consent_application_client").on(table.realmId, table.clientId),
    index("idx_application_oauth_consent_application_user").on(table.realmId, table.userId),
    foreignKey({
      name: "application_oauth_consent_client_fk",
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "application_oauth_consent_user_fk",
      columns: [table.realmId, table.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
  ],
);

// Migration 0904 limits ON DELETE SET NULL to session_id on the four composite
// session keys below. Drizzle cannot represent a column list for this action.
export const oauthGrant = iamSchema.table(
  "oauth_grant",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    userId: text("user_id").notNull(),
    sessionId: text("session_id"),
    authorizationCodeId: text("authorization_code_id").notNull(),
    consentId: text("consent_id"),
    resources: text("resources").array().notNull(),
    scopes: text("scopes").array().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.realmId, t.id),
    unique().on(t.realmId, t.clientId, t.authorizationCodeId),
    unique().on(t.realmId, t.id, t.clientId, t.userId, t.authorizationCodeId),
    unique().on(t.realmId, t.id, t.sessionId),
    check("oauth_grant_check", sql`${t.sessionId} IS NOT NULL OR ${t.revokedAt} IS NOT NULL`),
    index("oauth_grant_expiry").on(t.expiresAt),
    index("oauth_grant_session").on(t.realmId, t.userId, t.sessionId),
    index("oauth_grant_session_id").on(t.sessionId),
    foreignKey({
      columns: [t.realmId, t.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.realmId, t.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "oauth_grant_session_owner_fk",
      columns: [t.realmId, t.sessionId, t.userId],
      foreignColumns: [session.realmId, session.id, session.userId],
    }),
    foreignKey({
      columns: [t.realmId, t.consentId, t.clientId, t.userId],
      foreignColumns: [
        applicationOauthConsent.realmId,
        applicationOauthConsent.id,
        applicationOauthConsent.clientId,
        applicationOauthConsent.userId,
      ],
    }).onDelete("cascade"),
  ],
);

export const applicationOauthRefreshToken = iamSchema.table(
  "oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    token: text("token_hash").notNull(),
    predecessorId: text("predecessor_id"),
    endReason: text("end_reason"),
    clientId: text("client_id").notNull(),
    sessionId: text("session_id"),
    userId: text("user_id").notNull(),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id").notNull(),
    grantId: uuid("grant_id").notNull(),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revoked: timestamp("revoked", { withTimezone: true }),
    authTime: timestamp("auth_time", { withTimezone: true }),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    confirmation: jsonb("confirmation").$type<Record<string, unknown>>(),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    unique().on(table.realmId, table.id, table.grantId),
    foreignKey({
      columns: [table.realmId, table.predecessorId, table.grantId],
      foreignColumns: [table.realmId, table.id, table.grantId],
    }),
    check("oauth_refresh_token_check", sql`${table.predecessorId} IS DISTINCT FROM ${table.id}`),
    uniqueIndex("oauth_refresh_one_active")
      .on(table.realmId, table.grantId)
      .where(sql`${table.revoked} IS NULL`),
    uniqueIndex("oauth_refresh_one_successor")
      .on(table.realmId, table.predecessorId)
      .where(sql`${table.predecessorId} IS NOT NULL`),
    uniqueIndex("idx_application_oauth_refresh_token_token").on(table.token),
    check(
      "refresh_end_reason",
      sql`${table.endReason} IN ('rotated', 'consumed', 'revoked', 'replay', 'session', 'policy', 'disabled')`,
    ),
    check("refresh_end", sql`(${table.revoked} IS NULL) = (${table.endReason} IS NULL)`),
    uniqueIndex("idx_application_oauth_refresh_token_application_id").on(table.realmId, table.id),
    index("idx_application_oauth_refresh_token_application_client").on(
      table.realmId,
      table.clientId,
    ),
    index("idx_application_oauth_refresh_token_application_user").on(table.realmId, table.userId),
    index("oauth_refresh_token_session").on(table.sessionId, table.realmId),
    index("oauth_refresh_token_grant").on(table.grantId, table.realmId),
    index("idx_application_oauth_refresh_token_expires").on(table.realmId, table.expiresAt),
    index("idx_application_oauth_refresh_token_authorization_code").on(
      table.realmId,
      table.authorizationCodeId,
    ),
    foreignKey({
      name: "application_oauth_refresh_token_client_fk",
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "oauth_refresh_token_session_owner_fk",
      columns: [table.realmId, table.sessionId, table.userId],
      foreignColumns: [session.realmId, session.id, session.userId],
    }),
    foreignKey({
      columns: [table.realmId, table.grantId, table.sessionId],
      foreignColumns: [oauthGrant.realmId, oauthGrant.id, oauthGrant.sessionId],
    }),
    foreignKey({
      columns: [
        table.realmId,
        table.grantId,
        table.clientId,
        table.userId,
        table.authorizationCodeId,
      ],
      foreignColumns: [
        oauthGrant.realmId,
        oauthGrant.id,
        oauthGrant.clientId,
        oauthGrant.userId,
        oauthGrant.authorizationCodeId,
      ],
    }).onDelete("cascade"),
  ],
);

export type ApplicationOauthRefreshToken = typeof applicationOauthRefreshToken.$inferSelect;
export type NewApplicationOauthRefreshToken = typeof applicationOauthRefreshToken.$inferInsert;

export const applicationOauthAccessToken = iamSchema.table(
  "oauth_access_token",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    token: text("token"),
    clientId: text("client_id").notNull(),
    sessionId: text("session_id"),
    userId: text("user_id").notNull(),
    referenceId: text("reference_id"),
    refreshId: text("refresh_id"),
    authorizationCodeId: text("authorization_code_id").notNull(),
    grantId: uuid("grant_id").notNull(),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revoked: timestamp("revoked", { withTimezone: true }),
    confirmation: jsonb("confirmation").$type<Record<string, unknown>>(),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    unique().on(table.realmId, table.id),
    uniqueIndex("idx_application_oauth_access_token_token").on(table.token),
    index("idx_application_oauth_access_token_application_client").on(
      table.realmId,
      table.clientId,
    ),
    index("idx_application_oauth_access_token_application_user").on(table.realmId, table.userId),
    index("oauth_access_token_session").on(table.sessionId, table.realmId),
    index("oauth_access_token_grant").on(table.grantId, table.realmId),
    index("idx_application_oauth_access_token_application_refresh").on(
      table.realmId,
      table.refreshId,
    ),
    index("idx_application_oauth_access_token_expires").on(table.realmId, table.expiresAt),
    index("idx_application_oauth_access_token_authorization_code").on(
      table.realmId,
      table.authorizationCodeId,
    ),
    foreignKey({
      name: "application_oauth_access_token_client_fk",
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "oauth_access_token_session_owner_fk",
      columns: [table.realmId, table.sessionId, table.userId],
      foreignColumns: [session.realmId, session.id, session.userId],
    }),
    foreignKey({
      columns: [table.realmId, table.grantId, table.sessionId],
      foreignColumns: [oauthGrant.realmId, oauthGrant.id, oauthGrant.sessionId],
    }),
    foreignKey({
      columns: [
        table.realmId,
        table.grantId,
        table.clientId,
        table.userId,
        table.authorizationCodeId,
      ],
      foreignColumns: [
        oauthGrant.realmId,
        oauthGrant.id,
        oauthGrant.clientId,
        oauthGrant.userId,
        oauthGrant.authorizationCodeId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "application_oauth_access_token_refresh_fk",
      columns: [table.realmId, table.refreshId, table.grantId],
      foreignColumns: [
        applicationOauthRefreshToken.realmId,
        applicationOauthRefreshToken.id,
        applicationOauthRefreshToken.grantId,
      ],
    }).onDelete("cascade"),
  ],
);

export type ApplicationOauthAccessToken = typeof applicationOauthAccessToken.$inferSelect;
export type NewApplicationOauthAccessToken = typeof applicationOauthAccessToken.$inferInsert;

/** Protected resource of an application realm (Better Auth OAuth provider `oauthResource`). */
export const applicationOauthResource = iamSchema.table(
  "oauth_resource",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    accessTokenTtl: integer("access_token_ttl"),
    refreshTokenTtl: integer("refresh_token_ttl"),
    signingAlgorithm: text("signing_algorithm"),
    signingKeyId: text("signing_key_id"),
    allowedScopes: text("allowed_scopes").array(),
    customClaims: jsonb("custom_claims").$type<Record<string, unknown>>(),
    dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required")
      .notNull()
      .default(false),
    disabled: boolean("disabled").notNull().default(false),
    policyVersion: integer("policy_version").notNull().default(1),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_application_oauth_resource_identifier").on(table.identifier),
    uniqueIndex("idx_application_oauth_resource_application_identifier").on(
      table.realmId,
      table.identifier,
    ),
  ],
);

/** Client to resource link (Better Auth OAuth provider `oauthClientResource`). */
export const applicationOauthClientResource = iamSchema.table(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    resourceId: text("resource_id").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_application_oauth_client_resource_pair").on(
      table.realmId,
      table.clientId,
      table.resourceId,
    ),
    foreignKey({
      name: "application_oauth_client_resource_client_fk",
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "application_oauth_client_resource_resource_fk",
      columns: [table.realmId, table.resourceId],
      foreignColumns: [applicationOauthResource.realmId, applicationOauthResource.identifier],
    }).onDelete("cascade"),
  ],
);

export type ApplicationOauthConsent = typeof applicationOauthConsent.$inferSelect;
export type NewApplicationOauthConsent = typeof applicationOauthConsent.$inferInsert;

export const applicationAuthorizationContext = iamSchema.table(
  "auth_authorization_context",
  {
    twoFactorCookie: text("two_factor_cookie"),
    /** SHA-256 hash of the browser-held 256-bit opaque context id. */
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    redirectUriHash: text("redirect_uri_hash").notNull(),
    postLoginReturnPathHash: text("post_login_return_path_hash").notNull(),
    state: text("state").notNull(),
    nonce: text("nonce").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    codeChallengeMethod: varchar("code_challenge_method", { length: 8 }).notNull().default("S256"),
    scopes: text("scopes").array().notNull(),
    resource: text("resource").notNull(),
    secretKeyVersion: integer("secret_key_version").notNull(),
    channel: varchar("channel", { length: 16 })
      .$type<ApplicationAuthorizationChannel>()
      .notNull()
      .default("headless"),
    /** Failed headless credential steps; carried over by rotation. */
    failedAttempts: smallint("failed_attempts").notNull().default(0),
    /** Creation time of the first context of a rotation chain; carried over by rotation. */
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '10 minutes'`),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_application_authorization_context_application_client").on(
      table.realmId,
      table.clientId,
    ),
    index("idx_application_authorization_context_cleanup").on(table.expiresAt, table.consumedAt),
    unique().on(table.realmId, table.id),
    foreignKey({
      name: "application_authorization_context_client_fk",
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      name: "application_authorization_context_resource_fk",
      columns: [table.realmId, table.clientId, table.resource],
      foreignColumns: [
        applicationOauthClient.realmId,
        applicationOauthClient.clientId,
        applicationOauthClient.resourceAudience,
      ],
    }).onDelete("cascade"),
    check(
      "application_authorization_context_pkce_check",
      sql`${table.codeChallengeMethod} = 'S256'`,
    ),
    check(
      "application_authorization_context_ttl_check",
      sql`${table.expiresAt} = ${table.createdAt} + interval '10 minutes'`,
    ),
    check("application_authorization_context_scopes_check", sql`cardinality(${table.scopes}) > 0`),
    check("application_authorization_context_channel_check", sql`${table.channel} = 'headless'`),
    check(
      "application_authorization_context_failed_attempts_check",
      sql`${table.failedAttempts} >= 0`,
    ),
    check(
      "application_authorization_context_started_at_check",
      sql`${table.startedAt} <= ${table.createdAt}`,
    ),
  ],
);

export type ApplicationAuthorizationContext = typeof applicationAuthorizationContext.$inferSelect;
export type NewApplicationAuthorizationContext =
  typeof applicationAuthorizationContext.$inferInsert;

/**
 * One-time references used by headless social sign-in. A `launch` ticket lets
 * the browser start the provider redirect for a headless transaction; an
 * `error` reference lets the provider error callback return the browser to the
 * transaction's redirect URI. Only SHA-256 hashes of the opaque values are stored.
 */
export const applicationHeadlessSocialTicket = iamSchema.table(
  "auth_headless_social_ticket",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    contextId: text("context_id").notNull(),
    kind: varchar("kind", { length: 16 }).$type<ApplicationHeadlessSocialTicketKind>().notNull(),
    verifyUri: text("verify_uri"),
    provider: varchar("provider", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.realmId, table.contextId],
      foreignColumns: [applicationAuthorizationContext.realmId, applicationAuthorizationContext.id],
    }).onDelete("cascade"),
    index("idx_application_headless_social_ticket_context").on(table.contextId),
    index("idx_application_headless_social_ticket_cleanup").on(table.expiresAt, table.consumedAt),
    check(
      "application_headless_social_ticket_kind_check",
      sql`${table.kind} IN ('launch', 'error')`,
    ),
  ],
);

export type ApplicationHeadlessSocialTicket = typeof applicationHeadlessSocialTicket.$inferSelect;

/**
 * One-time references of a headless account connection. A `launch` ticket lets
 * the browser start linking a provider to the signed-in user's session; a
 * `return` reference brings the browser back to the client application page after the
 * provider. Only SHA-256 hashes of the opaque values are stored.
 */
export const applicationHeadlessAccountTicket = iamSchema.table(
  "auth_headless_account_ticket",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    userId: text("user_id").notNull(),
    clientId: text("client_id").notNull(),
    grantId: uuid("grant_id").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    kind: varchar("kind", { length: 16 }).$type<ApplicationHeadlessAccountTicketKind>().notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    returnUri: text("return_uri").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.realmId, table.clientId],
      foreignColumns: [applicationOauthClient.realmId, applicationOauthClient.clientId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.realmId, table.grantId],
      foreignColumns: [oauthGrant.realmId, oauthGrant.id],
    }).onDelete("cascade"),
    index("idx_application_headless_account_ticket_grant").on(table.realmId, table.grantId),
    index("idx_application_headless_account_ticket_session").on(table.realmId, table.sessionId),
    index("idx_application_headless_account_ticket_cleanup").on(table.expiresAt, table.consumedAt),
    foreignKey({
      name: "application_headless_account_ticket_session_fk",
      columns: [table.realmId, table.sessionId, table.userId],
      foreignColumns: [session.realmId, session.id, session.userId],
    }).onDelete("cascade"),
    check(
      "application_headless_account_ticket_kind_check",
      sql`${table.kind} IN ('launch', 'return')`,
    ),
    check(
      "application_headless_account_ticket_return_uri_check",
      sql`char_length(${table.returnUri}) BETWEEN 1 AND 2048`,
    ),
  ],
);

export type ApplicationHeadlessAccountTicket = typeof applicationHeadlessAccountTicket.$inferSelect;

export const applicationRegistrationConfirmation = iamSchema.table(
  "application_registration_confirmation",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    realmId: uuid("realm_id").notNull(),
    applicationId: uuid("application_id").notNull(),
    applicationUserId: text("application_user_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    policyRevision: integer("policy_revision").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    unique("application_registration_confirmation_application_user_unique").on(
      t.applicationId,
      t.applicationUserId,
    ),
    foreignKey({
      columns: [t.organizationId, t.applicationId],
      foreignColumns: [application.organizationId, application.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.realmId, t.applicationId],
      foreignColumns: [authRealm.id, authRealm.applicationId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.realmId, t.applicationUserId],
      foreignColumns: [applicationProfile.realmId, applicationProfile.id],
    }).onDelete("cascade"),
  ],
);
