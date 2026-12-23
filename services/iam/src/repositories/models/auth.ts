import { sql, type SQLWrapper } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { iamSchema } from "./schema.js";
import { application } from "./authorization.js";

export type RealmKind = "platform" | "application";

export const authRealm = iamSchema.table(
  "auth_realm",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    kind: text("kind").$type<RealmKind>().notNull(),
    applicationId: uuid("application_id")
      .unique()
      .references(() => application.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    revision: integer("revision").notNull().default(1),
  },
  (t) => [
    unique().on(t.id, t.kind),
    unique().on(t.id, t.applicationId),
    uniqueIndex("auth_one_platform")
      .on(t.kind)
      .where(sql`${t.kind} = 'platform'`),
    check(
      "auth_realm_owner",
      sql`(${t.kind} = 'platform' AND ${t.applicationId} IS NULL)
    OR (${t.kind} = 'application' AND ${t.applicationId} IS NOT NULL)`,
    ),
    check("auth_realm_revision_check", sql`${t.revision} > 0`),
  ],
);

/** Use a scalar subquery so an unknown application cannot resolve to the system Realm. */
export function applicationRealmId(id: string | SQLWrapper) {
  return sql<string>`(SELECT r.id FROM iam.auth_realm r WHERE r.application_id = ${id} AND r.kind = 'application')`;
}
export const platformRealmId = sql<string>`(SELECT r.id FROM iam.auth_realm r WHERE r.kind = 'platform' AND r.enabled)`;
export function owningApplication(id: SQLWrapper) {
  return sql<string>`(SELECT r.application_id FROM iam.auth_realm r WHERE r.id = ${id})`;
}

const identityFields = () => ({
  id: text("id").notNull(),
  realmId: uuid("realm_id").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  phoneNumber: varchar("phone_number", { length: 32 }),
  phoneNumberVerified: boolean("phone_number_verified").notNull().default(false),
  syntheticEmail: boolean("synthetic_email").notNull().default(false),
  status: varchar("status", { length: 16 })
    .$type<"active" | "blocked">()
    .notNull()
    .default("active"),
  credentialsVersion: integer("credentials_version").notNull().default(1),
  pendingEmail: text("pending_email"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const authUser = iamSchema.table(
  "auth_user",
  {
    ...identityFields(),
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique().on(t.realmId, t.id),
    unique().on(t.realmId, t.email),
    unique().on(t.realmId, t.phoneNumber),
    index("auth_user_status").on(t.realmId, t.status),
    check("auth_user_email_check", sql`${t.email} <> '' AND ${t.email} = lower(btrim(${t.email}))`),
    check("auth_user_status_check", sql`${t.status} IN ('active','blocked')`),
    check("auth_user_credentials_version_check", sql`${t.credentialsVersion} > 0`),
    check("auth_user_phone_number_check", sql`${t.phoneNumber} ~ '^[+][1-9][0-9]{6,14}$'`),
    check("auth_user_check", sql`NOT ${t.phoneNumberVerified} OR ${t.phoneNumber} IS NOT NULL`),
  ],
);

const names = () => ({ firstName: text("first_name"), lastName: text("last_name") });
const platformFields = () => ({
  locale: varchar("locale", { length: 10 }),
  avatarFileId: text("avatar_file_id"),
});
const profile = (kind: RealmKind) => ({
  id: text("id").primaryKey(),
  realmId: uuid("realm_id").notNull(),
  kind: text("kind").$type<RealmKind>().notNull().default(kind),
  ...names(),
  socialImage: text("social_image"),
});
export const platformUser = iamSchema.table(
  "platform_user",
  {
    ...profile("platform"),
    ...platformFields(),
    avatarAttachmentId: text("avatar_attachment_id"),
  },
  (t) => [
    unique().on(t.realmId, t.id),
    check(
      "platform_user_avatar_check",
      sql`(${t.avatarFileId} IS NULL) = (${t.avatarAttachmentId} IS NULL)`,
    ),
    check("platform_user_kind_check", sql`${t.kind} = 'platform'`),
    foreignKey({
      columns: [t.realmId, t.id],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.realmId, t.kind],
      foreignColumns: [authRealm.id, authRealm.kind],
    }).onDelete("cascade"),
  ],
);
export const applicationProfile = iamSchema.table(
  "application_user",
  {
    ...profile("application"),
    globalUserId: text("global_user_id").references(() => platformUser.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    unique().on(t.realmId, t.id),
    unique().on(t.realmId, t.globalUserId),
    check("application_user_kind_check", sql`${t.kind} = 'application'`),
    foreignKey({
      columns: [t.realmId, t.id],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.realmId, t.kind],
      foreignColumns: [authRealm.id, authRealm.kind],
    }).onDelete("cascade"),
  ],
);

const logicalUser = () => ({
  ...identityFields(),
  ...names(),
  name: text("name").notNull(),
  image: text("image"),
});
export const user = iamSchema
  .view("platform_identity", {
    ...logicalUser(),
    ...platformFields(),
    twoFactorEnabled: boolean("two_factor_enabled").notNull(),
  })
  .existing();
export type User = typeof user.$inferSelect;
export const applicationUser = iamSchema
  .view("application_identity", {
    ...logicalUser(),
    applicationId: uuid("application_id").notNull(),
    globalUserId: text("global_user_id"),
  })
  .existing();
export type ApplicationUser = typeof applicationUser.$inferSelect;

export const session = iamSchema.table(
  "auth_session",
  {
    operatorSession: boolean("operator_session").notNull().default(false),
    factorState: text("factor_state")
      .$type<"primary" | "setup" | "verified">()
      .notNull()
      .default("primary"),
    operatorEpoch: integer("operator_epoch"),
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.realmId, table.id, table.userId),
    uniqueIndex("idx_application_session_application_id").on(table.realmId, table.id),
    uniqueIndex("idx_application_session_application_token").on(table.realmId, table.token),
    index("idx_application_session_application_user").on(table.realmId, table.userId),
    index("idx_application_session_expires_at").on(table.expiresAt),
    foreignKey({
      name: "application_session_application_user_fk",
      columns: [table.realmId, table.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
  ],
);

export type Session = typeof session.$inferSelect;
export type NewSession = typeof session.$inferInsert;

export const account = iamSchema.table(
  "auth_account",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    idToken: text("id_token"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_application_account_application_id").on(table.realmId, table.id),
    uniqueIndex("idx_application_account_provider").on(
      table.realmId,
      table.providerId,
      table.accountId,
    ),
    index("idx_application_account_application_user").on(table.realmId, table.userId),
    foreignKey({
      name: "application_account_application_user_fk",
      columns: [table.realmId, table.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
  ],
);

export type Account = typeof account.$inferSelect;
export type NewAccount = typeof account.$inferInsert;

export const twoFactor = iamSchema.table(
  "auth_two_factor",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id").notNull(),
    userId: text("user_id").notNull(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    verified: boolean("verified").notNull().default(false),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    setupSessionId: text("setup_session_id"),
  },
  (t) => [
    unique().on(t.realmId, t.userId),
    foreignKey({
      columns: [t.realmId, t.userId],
      foreignColumns: [platformUser.realmId, platformUser.id],
    }).onDelete("cascade"),
  ],
);

export const verification = iamSchema.table(
  "auth_verification",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    identifier: text("identifier").notNull(),
    userId: text("user_id"),
    purpose: text("purpose"),
    address: text("address"),
    credentialsVersion: integer("credentials_version"),
    sessionId: text("session_id"),
    continuationHash: text("continuation_hash"),
    recoveryTokenHash: text("recovery_token_hash"),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.realmId, table.userId],
      foreignColumns: [authUser.realmId, authUser.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.realmId, table.sessionId, table.userId],
      foreignColumns: [session.realmId, session.id, session.userId],
    }).onDelete("cascade"),
    uniqueIndex("auth_one_login_code")
      .on(table.realmId, table.purpose, table.address)
      .where(sql`${table.purpose} IN ('phone_otp','email_otp')`),
    uniqueIndex("auth_recovery_token")
      .on(table.realmId, table.recoveryTokenHash)
      .where(sql`${table.recoveryTokenHash} IS NOT NULL`),
    index("auth_verification_owner").on(table.realmId, table.userId, table.purpose),
    check(
      "verification_binding",
      sql`${table.purpose} IS NULL OR
      (${table.purpose} IN ('email_otp','phone_otp') AND ${table.address} IS NOT NULL
       AND (${table.userId} IS NULL) = (${table.credentialsVersion} IS NULL)) OR
      (${table.purpose} IN ('change','verify','recovery')
      AND ${table.userId} IS NOT NULL AND ${table.address} IS NOT NULL AND ${table.credentialsVersion} IS NOT NULL
      AND (${table.purpose} <> 'change' OR ${table.sessionId} IS NOT NULL))`,
    ),
    check("verification_owner", sql`${table.sessionId} IS NULL OR ${table.userId} IS NOT NULL`),
    uniqueIndex("idx_application_verification_application_id").on(table.realmId, table.id),
    index("idx_application_verification_identifier").on(table.realmId, table.identifier),
    uniqueIndex("idx_application_verification_password_reset_user")
      .on(table.realmId, table.value)
      .where(sql`${table.purpose} = 'recovery'`),
    index("idx_application_verification_expires_at").on(table.expiresAt),
  ],
);

export const authDelivery = iamSchema.table(
  "auth_delivery",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    realmId: uuid("realm_id").notNull(),
    verificationId: text("verification_id").notNull(),
    purpose: text("purpose")
      .$type<"verify" | "change" | "recovery" | "email_otp" | "phone_otp">()
      .notNull(),
    envelope: text("envelope").notNull(),
    keyVersion: integer("key_version").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    projectId: uuid("project_id"),
    deliveryId: uuid("delivery_id").unique(),
    forwardedAt: timestamp("forwarded_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.realmId, t.verificationId],
      foreignColumns: [verification.realmId, verification.id],
    }).onDelete("cascade"),
    unique().on(t.realmId, t.verificationId),
    index("auth_delivery_due")
      .on(t.nextAttemptAt)
      .where(sql`${t.forwardedAt} IS NULL`),
    index("auth_delivery_expiration").on(t.expiresAt),
    check(
      "auth_delivery_purpose_check",
      sql`${t.purpose} IN ('verify','change','recovery','email_otp','phone_otp')`,
    ),
    check("auth_delivery_envelope_check", sql`${t.envelope} LIKE 'iam-auth-keyring.v1.%'`),
    check(
      "auth_delivery_envelope_version_check",
      sql`split_part(${t.envelope}, '.', 3) = ${t.keyVersion}::text`,
    ),
    check("auth_delivery_key_version_check", sql`${t.keyVersion} > 0`),
    check("auth_delivery_attempts_check", sql`${t.attempts} >= 0`),
  ],
);

export type Verification = typeof verification.$inferSelect;
export type NewVerification = typeof verification.$inferInsert;

export const jwks = iamSchema.table(
  "auth_jwks",
  {
    id: text("id").primaryKey(),
    realmId: uuid("realm_id")
      .notNull()
      .references(() => authRealm.id, { onDelete: "cascade" }),
    publicKey: text("public_key").notNull(),
    privateKey: text("private_key").notNull(),
    privateKeyKeyVersion: integer("private_key_key_version"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("idx_application_jwks_application_id").on(table.realmId, table.id),
    index("idx_application_jwks_application_created").on(table.realmId, table.createdAt),
    check(
      "jwks_private_key_encoding",
      sql`${table.privateKeyKeyVersion} IS NULL OR ${table.privateKey} LIKE 'iam-auth-keyring.v1.%' AND split_part(${table.privateKey}, '.', 3) = ${table.privateKeyKeyVersion}::text`,
    ),
    check("application_jwks_private_key_version_check", sql`${table.privateKeyKeyVersion} > 0`),
  ],
);

export type Jwks = typeof jwks.$inferSelect;
export type NewJwks = typeof jwks.$inferInsert;
