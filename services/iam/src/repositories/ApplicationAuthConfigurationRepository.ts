import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import type { InstancePolicy } from "@zaytra/service-config/platform";
import { prepareRealmClosure } from "./auth-session/lockSessions.js";
import { formatEnvelope, parseEnvelope } from "better-auth/crypto";
import { alias } from "drizzle-orm/pg-core";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import type { AuthRealm, RealmLocator } from "../auth/AuthScope.js";
import { platformBinding } from "../auth/platformBootstrap.js";
import {
  authConfiguration,
  authDelivery,
  authRealm,
  applicationOauthClient as client,
  applicationOauthClientResource as binding,
  applicationOauthResource as resource,
} from "./models/index.js";
import { and, count, eq, getTableColumns, getViewSelectedFields, isNull, sql } from "drizzle-orm";
import {
  account,
  twoFactor,
  applicationRealmId,
  owningApplication,
  session as applicationSession,
  jwks as applicationJwks,
  verification as applicationVerification,
} from "./models/auth.js";
import { provisionApplicationRealm, updateApplicationPolicy } from "./realmPolicy.js";
import {
  provisionedOrganization,
  readyOrganization,
} from "./organization/organizationReadiness.js";
import { ReadOnly, Transactional, type TransactionManager } from "@zaytra/service-runtime";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import {
  DEFAULT_APPLICATION_AUTH_CONFIGURATION,
  applicationAuthConfigurationPatchSchema,
  applicationAuthDeliveryProfileSchema,
  applicationAuthMutableConfigurationSchema,
  applicationAuthProviderCredentialsSchema,
  applicationAuthProviderScopesSchema,
  applicationAuthProviderStateSchema,
  createApplicationResource,
  normalizeApplicationAuthOrigin,
  type ApplicationAuthConfigurationPatch,
  type ApplicationAuthDeliveryProfileInput,
  type ApplicationAuthMutableConfiguration,
  type ApplicationAuthProviderCredentialsInput,
  type ApplicationAuthProviderStateInput,
} from "../auth/applicationAuthConfiguration.js";
import {
  APPLICATION_AUTH_PROVIDER_NAMES,
  assertApplicationSocialProviderScopes,
  parseApplicationAuthProviderName,
  type ApplicationAuthProviderName,
} from "../auth/applicationSocialProviders.js";
import { assertApplicationId } from "../auth/AuthScope.js";
import { ApplicationAuthKeyring, authPayloadContext } from "../services/ApplicationAuthKeyring.js";
import {
  createApplicationAuthLiveStateInvalidationEvent,
  type ApplicationAuthLiveStateInvalidationBus,
} from "../events/application-auth/index.js";
import { BaseRepository } from "./BaseRepository.js";
import {
  application,
  applicationAuthConfiguration,
  applicationAuthDeliveryProfile,
  applicationAuthOrigin,
  applicationAuthProvider,
  applicationAuthorizationContext,
  organization,
  type Application,
  type ApplicationAuthConfigurationRecord,
  type ApplicationAuthDeliveryProfile,
  type ApplicationAuthOrigin,
} from "./models/index.js";

export interface ProvisionApplicationInput {
  organizationId: string;
  name: string;
  displayName: string;
  description?: string | null;
  configuration?: Partial<ApplicationAuthMutableConfiguration>;
}

export interface ProvisionedApplication {
  application: Application;
  configuration: ApplicationAuthConfigurationRecord;
}

const provisionApplicationSchema = z
  .object({
    organizationId: z.string().uuid(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    displayName: z.string().trim().min(1).max(256),
    description: z.string().trim().max(4000).nullable().optional(),
    configuration: applicationAuthConfigurationPatchSchema.optional(),
  })
  .strict();

export interface ApplicationAuthProviderSummary {
  id: string;
  applicationId: string;
  provider: ApplicationAuthProviderName;
  enabled: boolean;
  scopes: string[];
  secretKeyVersion: number;
  updatedAt: string;
  updatedBy: string;
}

export interface ActiveRealmConfiguration {
  realm: AuthRealm;
  configuration: typeof authConfiguration.$inferSelect;
  revision: number;
  clientRevision: number;
  callbacks?: string[] | null;
  socialSignIn?: boolean;
  requireMfa?: boolean;
}

export class ApplicationAuthConfigurationRepository extends BaseRepository {
  constructor(
    db: Database,
    txManager: TransactionManager<Database>,
    private readonly keyring: ApplicationAuthKeyring,
    private readonly invalidation: ApplicationAuthLiveStateInvalidationBus,
  ) {
    super(db, txManager);
  }

  @Transactional()
  async provisionApplication(input: ProvisionApplicationInput): Promise<ProvisionedApplication> {
    const value = provisionApplicationSchema.parse(input);
    const configuration = applicationAuthMutableConfigurationSchema.parse({
      ...DEFAULT_APPLICATION_AUTH_CONFIGURATION,
      ...value.configuration,
    });
    const [activeOrganization] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, value.organizationId), readyOrganization))
      .limit(1)
      // Keep the organization ready until its new application and realm commit.
      .for("share");
    if (!activeOrganization) {
      throw new Error("Active organization does not exist");
    }
    const applicationId = await this.generateUuidV7();
    const [createdApplication] = await this.connection
      .insert(application)
      .values({
        id: applicationId,
        organizationId: value.organizationId,
        name: value.name,
        displayName: value.displayName,
        description: value.description,
      })
      .returning();
    if (!createdApplication) {
      throw new Error("Application could not be provisioned");
    }

    const [createdConfiguration] = await provisionApplicationRealm(
      this.connection,
      applicationId,
      false,
      {
        resource: createApplicationResource(applicationId),
        secretKeyVersion: this.keyring.activeVersion,
        ...configuration,
      },
    );
    if (!createdConfiguration) {
      throw new Error("Application auth configuration could not be provisioned");
    }

    return {
      application: createdApplication,
      configuration: createdConfiguration,
    };
  }

  @ReadOnly()
  async find(applicationId: string): Promise<ApplicationAuthConfigurationRecord | null> {
    assertApplicationId(applicationId);
    const [record] = await this.connection
      .select()
      .from(applicationAuthConfiguration)
      .where(eq(applicationAuthConfiguration.applicationId, applicationId))
      .limit(1);
    return record ?? null;
  }

  private async activeApplication(
    applicationId: string,
    tokenManagement: boolean,
  ): Promise<ActiveRealmConfiguration | null> {
    assertApplicationId(applicationId);
    const [record] = await this.connection
      .select({
        configuration: getViewSelectedFields(applicationAuthConfiguration),
        organizationId: application.organizationId,
        // Clients are soft-deleted. Every create, update and archive increases this sum.
        // Read it in the same snapshot as the realm's revision on every replica.
        clientRevision: sql<number>`(select coalesce(sum(${client.revision}),0)
          from ${client} where ${client.realmId}=${applicationAuthConfiguration.realmId})`.mapWith(
          Number,
        ),
      })
      .from(applicationAuthConfiguration)
      .innerJoin(application, eq(application.id, applicationAuthConfiguration.applicationId))
      .innerJoin(organization, eq(organization.id, application.organizationId))
      .where(
        and(
          eq(applicationAuthConfiguration.applicationId, applicationId),
          eq(applicationAuthConfiguration.realmEnabled, true),
          isNull(application.deletedAt),
          tokenManagement ? provisionedOrganization : readyOrganization,
        ),
      )
      .limit(1);
    if (!record || record.configuration.applicationId !== applicationId) {
      return null;
    }
    const {
      applicationId: _,
      revision,
      realmEnabled: _enabled,
      ...configuration
    } = record.configuration;
    return {
      realm: {
        kind: "application",
        id: configuration.realmId,
        applicationId,
        organizationId: record.organizationId,
      },
      configuration,
      revision,
      clientRevision: record.clientRevision,
    };
  }

  @ReadOnly()
  async findActiveRealm(
    locator: RealmLocator,
    tokenManagement = false,
  ): Promise<ActiveRealmConfiguration | null> {
    if (locator.kind === "application") {
      return this.activeApplication(locator.applicationId, tokenManagement);
    }
    if (locator.kind !== "platform") {
      return null;
    }
    const [row] = await this.connection
      .select({
        configuration: authConfiguration,
        revision: authRealm.revision,
        clientRevision: client.revision,
        callbacks: client.redirectUris,
        policy: sql<InstancePolicy | null>`(SELECT settings FROM iam.instance_settings)`,
      })
      .from(authRealm)
      .innerJoin(authConfiguration, eq(authConfiguration.realmId, authRealm.id))
      .innerJoin(
        client,
        and(
          eq(client.realmId, authRealm.id),
          eq(client.clientId, platformBinding(locator).clientId),
        ),
      )
      .innerJoin(
        binding,
        and(
          eq(binding.realmId, authRealm.id),
          eq(binding.clientId, client.clientId),
          eq(binding.resourceId, platformBinding(locator).resource),
        ),
      )
      .innerJoin(
        resource,
        and(eq(resource.realmId, authRealm.id), eq(resource.identifier, binding.resourceId)),
      )
      .where(
        and(
          eq(authRealm.kind, "platform"),
          eq(authRealm.enabled, true),
          eq(client.resourceAudience, platformBinding(locator).resource),
          eq(client.disabled, false),
          isNull(client.deletedAt),
          eq(client.public, false),
          eq(client.requirePKCE, true),
          eq(client.skipConsent, true),
          eq(client.tokenEndpointAuthMethod, "client_secret_basic"),
          eq(resource.disabled, false),
        ),
      );
    if (!row) {
      return null;
    }
    const { policy, ...base } = row;
    const settings = locator.mode === "OPERATOR" ? null : policy;
    return {
      ...base,
      configuration: {
        ...row.configuration,
        resource: platformBinding(locator).resource,
        ...(settings
          ? {
              passwordSignInEnabled: settings.passwordSignIn,
              passwordSignUpEnabled: settings.passwordSignIn,
              passwordResetEnabled: settings.passwordSignIn,
              emailOtpSignInEnabled: settings.emailOtpSignIn,
              sessionTtlSeconds: settings.sessionTtlSeconds,
              refreshTokenTtlSeconds: settings.refreshTtlSeconds,
            }
          : {}),
      },
      requireMfa: policy?.requireMfa === true,
      ...(settings ? { socialSignIn: settings.socialSignIn } : {}),
      realm: { ...locator, id: row.configuration.realmId },
    };
  }

  @ReadOnly()
  async realmOrigins(realmId: string) {
    return this.connection
      .select({ origin: applicationAuthOrigin.origin })
      .from(applicationAuthOrigin)
      .where(eq(applicationAuthOrigin.realmId, realmId));
  }

  @Transactional()
  async update(
    applicationId: string,

    patch: ApplicationAuthConfigurationPatch,
  ): Promise<ApplicationAuthConfigurationRecord> {
    const current = await this.requireConfiguration(applicationId);
    const parsedPatch = applicationAuthConfigurationPatchSchema.parse(patch);
    const mutable = applicationAuthMutableConfigurationSchema.parse({
      registrationMode: current.registrationMode,
      passwordSignUpEnabled: current.passwordSignUpEnabled,
      passwordSignInEnabled: current.passwordSignInEnabled,
      passwordResetEnabled: current.passwordResetEnabled,
      emailVerificationRequired: current.emailVerificationRequired,
      emailOtpSignInEnabled: current.emailOtpSignInEnabled,
      emailOtpSignUpEnabled: current.emailOtpSignUpEnabled,
      phoneOtpSignInEnabled: current.phoneOtpSignInEnabled,
      phoneOtpSignUpEnabled: current.phoneOtpSignUpEnabled,
      accessTokenTtlSeconds: current.accessTokenTtlSeconds,
      idTokenTtlSeconds: current.idTokenTtlSeconds,
      refreshTokenTtlSeconds: current.refreshTokenTtlSeconds,
      sessionTtlSeconds: current.sessionTtlSeconds,
      defaultLocale: current.defaultLocale,
      ...parsedPatch,
    });

    const [updated] = await updateApplicationPolicy(this.connection, applicationId, {
      ...mutable,
    });
    if (!updated) {
      throw new Error("Application auth configuration does not exist");
    }
    return updated;
  }

  @Transactional()
  async enableRealm(applicationId: string): Promise<ApplicationAuthConfigurationRecord> {
    await this.requireConfiguration(applicationId);
    this.keyring.assertVersionsAvailable(await this.listUsedKeyVersions(applicationId));
    const [updated] = await updateApplicationPolicy(this.connection, applicationId, {
      realmEnabled: true,
    });
    if (!updated) {
      throw new Error("Application auth configuration does not exist");
    }
    return updated;
  }

  async emergencyDisable(applicationId: string): Promise<ApplicationAuthConfigurationRecord> {
    assertApplicationId(applicationId);
    const updated = await this.txManager.run(async () => {
      const [record] = await updateApplicationPolicy(this.connection, applicationId, {
        realmEnabled: false,
      });
      return record ?? null;
    });
    if (!updated) {
      throw new Error("Application auth configuration does not exist");
    }
    await this.invalidation.publish(
      createApplicationAuthLiveStateInvalidationEvent({
        kind: "application",
        applicationId,
      }),
    );
    return updated;
  }

  // Platform rotation is explicit. Preserve live platform sessions and signing keys.
  @Transactional()
  async rotatePlatformSecret(targetKeyVersion: number) {
    this.keyring.assertVersionsAvailable([targetKeyVersion]);
    const [realm] = await this.connection
      .select({ id: authRealm.id })
      .from(authRealm)
      .where(eq(authRealm.kind, "platform"))
      .for("update");
    if (!realm) {
      throw new Error("Missing platform realm");
    }
    const [updated] = await this.connection
      .update(authConfiguration)
      .set({ secretKeyVersion: targetKeyVersion, updatedAt: fromEpochMilliseconds(Date.now()) })
      .where(eq(authConfiguration.realmId, realm.id))
      .returning();
    if (!updated) {
      throw new Error("Missing platform policy");
    }
    await this.connection
      .update(authRealm)
      .set({ revision: sql`${authRealm.revision} + 1` })
      .where(eq(authRealm.id, realm.id));
    return updated;
  }

  @Transactional()
  async rotateRealmSecret(
    applicationId: string,
    targetKeyVersion: number,
  ): Promise<ApplicationAuthConfigurationRecord> {
    this.keyring.assertVersionsAvailable([targetKeyVersion]);
    const [updated] = await updateApplicationPolicy(this.connection, applicationId, {
      secretKeyVersion: targetKeyVersion,
    });
    if (!updated) {
      throw new Error("Application auth configuration does not exist");
    }

    await this.connection
      .delete(applicationAuthorizationContext)
      .where(eq(applicationAuthorizationContext.realmId, applicationRealmId(applicationId)));
    await this.connection
      .delete(applicationVerification)
      .where(eq(applicationVerification.realmId, applicationRealmId(applicationId)));
    await prepareRealmClosure(this.connection, updated.realmId);
    await this.connection
      .delete(applicationSession)
      .where(eq(applicationSession.realmId, applicationRealmId(applicationId)));
    return updated;
  }

  @Transactional()
  async addOrigin(
    applicationId: string,
    origin: string,
    options: { allowInsecureLocalhost: boolean },
  ): Promise<ApplicationAuthOrigin> {
    assertApplicationId(applicationId);
    const normalizedOrigin = normalizeApplicationAuthOrigin(origin, options);
    const [created] = await this.connection
      .insert(applicationAuthOrigin)
      .values({ realmId: applicationRealmId(applicationId), origin: normalizedOrigin })
      .returning({
        ...getTableColumns(applicationAuthOrigin),
        applicationId: owningApplication(applicationAuthOrigin.realmId),
      });
    if (!created) {
      throw new Error("Application auth origin could not be created");
    }
    await this.bumpRevision(applicationId);
    return created;
  }

  @ReadOnly()
  async listOrigins(applicationId: string): Promise<ApplicationAuthOrigin[]> {
    assertApplicationId(applicationId);
    return this.connection
      .select({
        ...getTableColumns(applicationAuthOrigin),
        applicationId: owningApplication(applicationAuthOrigin.realmId),
      })
      .from(applicationAuthOrigin)
      .where(eq(applicationAuthOrigin.realmId, applicationRealmId(applicationId)));
  }

  @Transactional()
  async removeOrigin(applicationId: string, originId: string): Promise<boolean> {
    assertApplicationId(applicationId);
    const rows = await this.connection
      .delete(applicationAuthOrigin)
      .where(
        and(
          eq(applicationAuthOrigin.realmId, applicationRealmId(applicationId)),
          eq(applicationAuthOrigin.id, originId),
        ),
      )
      .returning({ id: applicationAuthOrigin.id });
    if (rows.length === 1) {
      await this.bumpRevision(applicationId);
    }
    return rows.length === 1;
  }

  @Transactional()
  async upsertProvider(
    applicationId: string,
    input: ApplicationAuthProviderCredentialsInput,
  ): Promise<ApplicationAuthProviderSummary> {
    assertApplicationId(applicationId);
    const value = applicationAuthProviderCredentialsSchema.parse(input);
    const keyVersion = this.keyring.activeVersion;
    const { realmId } = await this.requireConfiguration(applicationId);
    const encryptedClientId = this.keyring.encrypt(value.clientId, {
      realmId,
      model: "provider",
      provider: value.provider,
      field: "clientId",
    });
    const encryptedClientSecret = this.keyring.encrypt(value.clientSecret, {
      realmId,
      model: "provider",
      provider: value.provider,
      field: "clientSecret",
    });
    const now = fromEpochMilliseconds(Date.now());
    const [record] = await this.connection
      .insert(applicationAuthProvider)
      .values({
        realmId: applicationRealmId(applicationId),
        provider: value.provider,
        enabled: value.enabled,
        encryptedClientId,
        encryptedClientSecret,
        secretKeyVersion: keyVersion,
        scopesJson: value.scopes,
        updatedBy: value.updatedBy,
      })
      .onConflictDoUpdate({
        target: [applicationAuthProvider.realmId, applicationAuthProvider.provider],
        set: {
          enabled: value.enabled,
          encryptedClientId,
          encryptedClientSecret,
          secretKeyVersion: keyVersion,
          scopesJson: value.scopes,
          updatedAt: now,
          updatedBy: value.updatedBy,
        },
      })
      .returning({
        ...getTableColumns(applicationAuthProvider),
        applicationId: owningApplication(applicationAuthProvider.realmId),
      });
    if (!record) {
      throw new Error("Application auth provider could not be saved");
    }
    await this.bumpRevision(applicationId);
    return providerSummary(record);
  }

  @ReadOnly()
  async listConfiguredProviders(realmId: string) {
    const records = await this.connection
      .select()
      .from(applicationAuthProvider)
      .where(eq(applicationAuthProvider.realmId, realmId));
    return records
      .map((record) => {
        const provider = parseApplicationAuthProviderName(record.provider);
        const scopes = applicationAuthProviderScopesSchema.parse(record.scopesJson);
        assertApplicationSocialProviderScopes(provider, scopes);
        this.keyring.assertVersionsAvailable([record.secretKeyVersion]);
        if (
          this.keyring.getEnvelopeKeyVersion(record.encryptedClientId) !==
            record.secretKeyVersion ||
          this.keyring.getEnvelopeKeyVersion(record.encryptedClientSecret) !==
            record.secretKeyVersion
        ) {
          throw new Error("Application auth provider key version mismatch");
        }
        if (!record.enabled) {
          return { provider, enabled: false as const };
        }

        const clientId = this.keyring.decrypt(record.encryptedClientId, {
          realmId,
          model: "provider",
          provider,
          field: "clientId",
        });
        const clientSecret = this.keyring.decrypt(record.encryptedClientSecret, {
          realmId,
          model: "provider",
          provider,
          field: "clientSecret",
        });
        const validated = applicationAuthProviderCredentialsSchema.parse({
          provider,
          enabled: true,
          clientId,
          clientSecret,
          scopes,
          updatedBy: record.updatedBy,
        });
        return {
          provider,
          enabled: true as const,
          clientId: validated.clientId,
          clientSecret: validated.clientSecret,
          scopes: validated.scopes,
        };
      })
      .sort(
        (left, right) =>
          APPLICATION_AUTH_PROVIDER_NAMES.indexOf(left.provider) -
          APPLICATION_AUTH_PROVIDER_NAMES.indexOf(right.provider),
      );
  }

  @Transactional()
  async removeProvider(
    applicationId: string,
    provider: ApplicationAuthProviderName,
  ): Promise<boolean> {
    assertApplicationId(applicationId);
    const validProvider = parseApplicationAuthProviderName(provider);
    const rows = await this.connection
      .delete(applicationAuthProvider)
      .where(
        and(
          eq(applicationAuthProvider.realmId, applicationRealmId(applicationId)),
          eq(applicationAuthProvider.provider, validProvider),
          eq(applicationAuthProvider.enabled, false),
        ),
      )
      .returning({ id: applicationAuthProvider.id });
    if (rows.length === 1) {
      await this.bumpRevision(applicationId);
    }
    return rows.length === 1;
  }

  @Transactional()
  async setProviderEnabled(
    applicationId: string,
    input: ApplicationAuthProviderStateInput,
  ): Promise<ApplicationAuthProviderSummary> {
    assertApplicationId(applicationId);
    const value = applicationAuthProviderStateSchema.parse(input);
    const [current] = await this.connection
      .select({
        ...getTableColumns(applicationAuthProvider),
        applicationId: owningApplication(applicationAuthProvider.realmId),
      })
      .from(applicationAuthProvider)
      .where(
        and(
          eq(applicationAuthProvider.realmId, applicationRealmId(applicationId)),
          eq(applicationAuthProvider.provider, value.provider),
        ),
      )
      .limit(1);
    if (!current) {
      throw new Error("Application auth provider is not configured");
    }
    const summary = providerSummary(current);
    this.keyring.assertVersionsAvailable([current.secretKeyVersion]);
    if (
      this.keyring.getEnvelopeKeyVersion(current.encryptedClientId) !== current.secretKeyVersion ||
      this.keyring.getEnvelopeKeyVersion(current.encryptedClientSecret) !== current.secretKeyVersion
    ) {
      throw new Error("Application auth provider key version mismatch");
    }
    if (value.enabled) {
      applicationAuthProviderCredentialsSchema.parse({
        provider: summary.provider,
        enabled: true,
        clientId: this.keyring.decrypt(current.encryptedClientId, {
          realmId: current.realmId,
          model: "provider",
          provider: summary.provider,
          field: "clientId",
        }),
        clientSecret: this.keyring.decrypt(current.encryptedClientSecret, {
          realmId: current.realmId,
          model: "provider",
          provider: summary.provider,
          field: "clientSecret",
        }),
        scopes: summary.scopes,
        updatedBy: value.updatedBy,
      });
    }
    const [updated] = await this.connection
      .update(applicationAuthProvider)
      .set({
        enabled: value.enabled,
        updatedAt: fromEpochMilliseconds(Date.now()),
        updatedBy: value.updatedBy,
      })
      .where(
        and(
          eq(applicationAuthProvider.id, current.id),
          eq(applicationAuthProvider.realmId, applicationRealmId(applicationId)),
          eq(applicationAuthProvider.provider, value.provider),
        ),
      )
      .returning({
        ...getTableColumns(applicationAuthProvider),
        applicationId: owningApplication(applicationAuthProvider.realmId),
      });
    if (!updated) {
      throw new Error("Application auth provider could not be updated");
    }
    await this.bumpRevision(applicationId);
    return providerSummary(updated);
  }

  @Transactional()
  async upsertDeliveryProfile(
    applicationId: string,
    input: ApplicationAuthDeliveryProfileInput,
  ): Promise<ApplicationAuthDeliveryProfile> {
    assertApplicationId(applicationId);
    const value = applicationAuthDeliveryProfileSchema.parse(input);
    const [record] = await this.connection
      .insert(applicationAuthDeliveryProfile)
      .values({ realmId: applicationRealmId(applicationId), ...value })
      .onConflictDoUpdate({
        target: applicationAuthDeliveryProfile.realmId,
        set: { ...value, updatedAt: fromEpochMilliseconds(Date.now()) },
      })
      .returning({
        ...getTableColumns(applicationAuthDeliveryProfile),
        applicationId: owningApplication(applicationAuthDeliveryProfile.realmId),
      });
    if (!record) {
      throw new Error("Application auth delivery profile could not be saved");
    }
    await this.bumpRevision(applicationId);
    return record;
  }

  @ReadOnly()
  async findDeliveryProfile(applicationId: string): Promise<ApplicationAuthDeliveryProfile | null> {
    assertApplicationId(applicationId);
    const [record] = await this.connection
      .select({
        ...getTableColumns(applicationAuthDeliveryProfile),
        applicationId: owningApplication(applicationAuthDeliveryProfile.realmId),
      })
      .from(applicationAuthDeliveryProfile)
      .where(eq(applicationAuthDeliveryProfile.realmId, applicationRealmId(applicationId)))
      .limit(1);
    return record ?? null;
  }

  @ReadOnly()
  async listUsedKeyVersions(applicationId?: string): Promise<number[]> {
    const configurationRows = await this.connection
      .select({ version: authConfiguration.secretKeyVersion })
      .from(authConfiguration)
      .where(
        applicationId
          ? eq(authConfiguration.realmId, applicationRealmId(applicationId))
          : undefined,
      );
    const providerRows = await this.connection
      .select({ version: applicationAuthProvider.secretKeyVersion })
      .from(applicationAuthProvider)
      .where(
        applicationId
          ? eq(applicationAuthProvider.realmId, applicationRealmId(applicationId))
          : undefined,
      );
    const deliveryRows = await this.connection
      .selectDistinct({ version: authDelivery.keyVersion })
      .from(authDelivery)
      .where(
        applicationId ? eq(authDelivery.realmId, applicationRealmId(applicationId)) : undefined,
      );
    const phoneRows = await this.connection
      .selectDistinct({
        version: sql<string>`split_part(${applicationVerification.value},'.',3)`.mapWith(Number),
      })
      .from(applicationVerification)
      .where(
        and(
          applicationId
            ? eq(applicationVerification.realmId, applicationRealmId(applicationId))
            : undefined,
          sql`${applicationVerification.purpose} = 'phone_otp' AND ${applicationVerification.value} LIKE 'iam-auth-keyring.v1.%'`,
        ),
      );
    const jwksRows = await this.connection
      .select({ version: applicationJwks.privateKeyKeyVersion })
      .from(applicationJwks)
      .where(
        applicationId ? eq(applicationJwks.realmId, applicationRealmId(applicationId)) : undefined,
      );
    // Better Auth 1.7 stores versioned $ba$<version>$ envelopes on social accounts.
    // Read distinct versions only. These tokens never leave the rotation transaction.
    // An unexpected stored format must fail readiness explicitly. Ignoring the row
    // would allow an operator to retire a key without accounting for its users.
    const tokenVersion = (
      column:
        | typeof account.accessToken
        | typeof account.refreshToken
        | typeof twoFactor.secret
        | typeof twoFactor.backupCodes,
    ) =>
      sql<string | null>`CASE WHEN ${column} IS NULL OR ${column} = '' THEN NULL
        WHEN ${column} ~ '^[$]ba[$][1-9][0-9]*[$].+$' THEN split_part(${column}, '$', 3)
        ELSE 'invalid' END`;
    const tokenVersions = await this.connection
      .selectDistinct({
        access: tokenVersion(account.accessToken),
        refresh: tokenVersion(account.refreshToken),
      })
      .from(account)
      .where(
        and(
          applicationId ? eq(account.realmId, applicationRealmId(applicationId)) : undefined,
          sql`(${account.accessToken} IS NOT NULL OR ${account.refreshToken} IS NOT NULL)`,
        ),
      );
    const factorVersions = applicationId
      ? []
      : await this.connection
          .selectDistinct({
            access: tokenVersion(twoFactor.secret),
            refresh: tokenVersion(twoFactor.backupCodes),
          })
          .from(twoFactor);
    const readVersion = (value: string | null, kind: string) => {
      const version = Number(value);
      if (!Number.isSafeInteger(version) || version < 1) {
        throw new Error("Invalid encrypted " + kind + " version");
      }
      return { version };
    };
    const accountRows = tokenVersions.flatMap(({ access, refresh }) =>
      [access, refresh].flatMap((value) =>
        value === null ? [] : [readVersion(value, "OAuth account token")],
      ),
    );
    const factorRows = factorVersions.flatMap(({ access, refresh }) => [
      readVersion(access, "authenticator secret"),
      readVersion(refresh, "backup codes"),
    ]);
    return [
      ...new Set(
        [
          ...configurationRows,
          ...providerRows,
          ...jwksRows,
          ...accountRows,
          ...factorRows,
          ...deliveryRows,
          ...phoneRows,
        ]
          .map((row) => row.version)
          .filter((version): version is number => version !== null),
      ),
    ].sort((left, right) => left - right);
  }

  async assertKeyringReady(): Promise<void> {
    try {
      this.keyring.assertVersionsAvailable(await this.listUsedKeyVersions());
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`Application auth keyring readiness check failed: ${message}`, {
        cause: error,
      });
    }
  }

  /**
   * Idempotent batch used by the root-key re-encryption runbook.
   * Plaintext exists only inside this method and is never returned or logged.
   */
  @Transactional()
  async reencryptStoredSecrets(
    sourceVersion: number,
    targetVersion: number,
    batchSize = 100,
  ): Promise<{
    providers: number;
    signingKeys: number;
    accounts: number;
    factors: number;
    phoneOtps: number;
    deliveries: number;
    remaining: number;
  }> {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) {
      throw new Error("Application auth re-encryption batch size is invalid");
    }
    if (sourceVersion === targetVersion) {
      throw new Error("Rotation requires distinct key versions");
    }
    this.keyring.assertVersionsAvailable([sourceVersion, targetVersion]);
    const providers = await this.connection
      .select({
        ...getTableColumns(applicationAuthProvider),
        applicationId: owningApplication(applicationAuthProvider.realmId),
      })
      .from(applicationAuthProvider)
      .where(eq(applicationAuthProvider.secretKeyVersion, sourceVersion))
      .limit(batchSize)
      .for("update", { skipLocked: true });
    let providerCount = 0;
    for (const provider of providers) {
      const providerName = providerSummary(provider).provider;
      const clientIdContext = {
        realmId: provider.realmId,
        model: "provider" as const,
        provider: providerName,
        field: "clientId" as const,
      };
      const clientSecretContext = {
        realmId: provider.realmId,
        model: "provider" as const,
        provider: providerName,
        field: "clientSecret" as const,
      };
      const encryptedClientId = this.keyring.reencrypt(
        provider.encryptedClientId,
        clientIdContext,
        targetVersion,
      );
      const encryptedClientSecret = this.keyring.reencrypt(
        provider.encryptedClientSecret,
        clientSecretContext,
        targetVersion,
      );
      const rows = await this.connection
        .update(applicationAuthProvider)
        .set({
          encryptedClientId,
          encryptedClientSecret,
          secretKeyVersion: targetVersion,
          updatedAt: fromEpochMilliseconds(Date.now()),
        })
        .where(
          and(
            eq(applicationAuthProvider.id, provider.id),
            eq(applicationAuthProvider.realmId, provider.realmId),
          ),
        )
        .returning({ id: applicationAuthProvider.id });
      if (rows.length !== 1) {
        throw new Error("Application auth provider could not be re-encrypted");
      }
      providerCount += 1;
    }

    const remainingCapacity = batchSize - providerCount;
    // PostgreSQL requires an unqualified name after FOR UPDATE OF. Lock only the key,
    // leaving the realm available to concurrent sign-ins and policy changes.
    const keyRow = alias(applicationJwks, "signing_key");
    const signingKeys =
      remainingCapacity > 0
        ? await this.connection
            .select({ ...getTableColumns(keyRow), kind: authRealm.kind })
            .from(keyRow)
            .innerJoin(authRealm, eq(authRealm.id, keyRow.realmId))
            .where(eq(keyRow.privateKeyKeyVersion, sourceVersion))
            .limit(remainingCapacity)
            .for("update", { of: keyRow, skipLocked: true })
        : [];
    let signingKeyCount = 0;
    const secrets = new ApplicationAuthSecretService(this.keyring);
    for (const signingKey of signingKeys) {
      const privateKey = await secrets.reencryptSigningKey(
        { kind: signingKey.kind, id: signingKey.realmId },
        signingKey.id,
        signingKey.privateKey,
        targetVersion,
      );
      const rows = await this.connection
        .update(applicationJwks)
        .set({ privateKey, privateKeyKeyVersion: targetVersion })
        .where(
          and(
            eq(applicationJwks.realmId, signingKey.realmId),
            eq(applicationJwks.id, signingKey.id),
            eq(applicationJwks.privateKeyKeyVersion, sourceVersion),
          ),
        )
        .returning({ id: applicationJwks.id });
      if (rows.length !== 1) {
        throw new Error("Application signing key could not be re-encrypted");
      }
      signingKeyCount += 1;
    }

    const prefix = formatEnvelope(sourceVersion, "");
    const social = alias(account, "social_account");
    const usesSource = sql`(starts_with(${social.accessToken}, ${prefix}) OR starts_with(${social.refreshToken}, ${prefix}))`;
    const capacity = remainingCapacity - signingKeyCount;
    const rows =
      capacity > 0
        ? await this.connection
            .select({
              id: social.id,
              realmId: social.realmId,
              kind: authRealm.kind,
              accessToken: social.accessToken,
              refreshToken: social.refreshToken,
            })
            .from(social)
            .innerJoin(authRealm, eq(social.realmId, authRealm.id))
            .where(usesSource)
            .limit(capacity)
            .for("update", { of: social, skipLocked: true })
        : [];
    for (const row of rows) {
      const rotate = (value: string | null) =>
        value && parseEnvelope(value)?.version === sourceVersion
          ? secrets.reencryptProviderValue(
              { id: row.realmId, kind: row.kind },
              value,
              targetVersion,
            )
          : value;
      await this.connection
        .update(account)
        .set({
          accessToken: await rotate(row.accessToken),
          refreshToken: await rotate(row.refreshToken),
        })
        .where(and(eq(account.realmId, row.realmId), eq(account.id, row.id)));
    }
    const factorSource = sql`(starts_with(${twoFactor.secret}, ${prefix}) OR starts_with(${twoFactor.backupCodes}, ${prefix}))`;
    const factorCapacity = capacity - rows.length;
    const factors =
      factorCapacity > 0
        ? await this.connection
            .select()
            .from(twoFactor)
            .where(factorSource)
            .orderBy(twoFactor.id)
            .limit(factorCapacity)
            .for("update", { skipLocked: true })
        : [];
    for (const factor of factors) {
      const rotate = (value: string) =>
        parseEnvelope(value)?.version === sourceVersion
          ? secrets.reencryptProviderValue(
              { id: factor.realmId, kind: "platform" },
              value,
              targetVersion,
            )
          : value;
      await this.connection
        .update(twoFactor)
        .set({
          secret: await rotate(factor.secret),
          backupCodes: await rotate(factor.backupCodes),
        })
        .where(and(eq(twoFactor.id, factor.id), eq(twoFactor.realmId, factor.realmId)));
    }
    const [factorRemaining] = await this.connection
      .select({ value: count() })
      .from(twoFactor)
      .where(factorSource);
    // Lock proofs before their dependent outbox rows. Count skipped locks as remaining work.
    const phoneSource = sql`${applicationVerification.purpose} = 'phone_otp'
      AND starts_with(${applicationVerification.value}, ${"iam-auth-keyring.v1." + sourceVersion + "."})`;
    const phoneCapacity = factorCapacity - factors.length;
    const phoneRows =
      phoneCapacity > 0
        ? await this.connection
            .select({
              id: applicationVerification.id,
              realmId: applicationVerification.realmId,
              value: applicationVerification.value,
              expired: sql<boolean>`${applicationVerification.expiresAt} <= clock_timestamp()`,
            })
            .from(applicationVerification)
            .where(phoneSource)
            .orderBy(applicationVerification.id)
            .limit(phoneCapacity)
            .for("update", { skipLocked: true })
        : [];
    for (const phone of phoneRows) {
      const match = and(
        eq(applicationVerification.realmId, phone.realmId),
        eq(applicationVerification.id, phone.id),
      );
      if (phone.expired) {
        await this.connection.delete(applicationVerification).where(match);
        continue;
      }
      const value = this.keyring.reencrypt(
        phone.value,
        authPayloadContext("phone-otp", phone.realmId, phone.id),
        targetVersion,
      );
      await this.connection.update(applicationVerification).set({ value }).where(match);
    }
    const deliveryCapacity = phoneCapacity - phoneRows.length;
    const deliverySource = eq(authDelivery.keyVersion, sourceVersion);
    const deliveries =
      deliveryCapacity > 0
        ? await this.connection
            .select({
              id: authDelivery.id,
              realmId: authDelivery.realmId,
              envelope: authDelivery.envelope,
              expired: sql<boolean>`${authDelivery.expiresAt} <= clock_timestamp()`,
            })
            .from(authDelivery)
            .where(deliverySource)
            .orderBy(authDelivery.id)
            .limit(deliveryCapacity)
            .for("update", { skipLocked: true })
        : [];
    for (const row of deliveries) {
      const match = and(eq(authDelivery.realmId, row.realmId), eq(authDelivery.id, row.id));
      if (row.expired) {
        // The regular proof expiry pass also clears pending addresses after a successful send.
        await this.connection.delete(authDelivery).where(match);
        continue;
      }
      const envelope = this.keyring.reencrypt(
        row.envelope,
        authPayloadContext("delivery", row.realmId, row.id),
        targetVersion,
      );
      await this.connection
        .update(authDelivery)
        .set({ envelope, keyVersion: targetVersion })
        .where(match);
    }
    const [phoneRemaining] = await this.connection
      .select({ value: count() })
      .from(applicationVerification)
      .where(phoneSource);
    const [deliveryRemaining] = await this.connection
      .select({ value: count() })
      .from(authDelivery)
      .where(deliverySource);
    const [accountRemaining] = await this.connection
      .select({ value: count() })
      .from(social)
      .where(usesSource);
    const providerRemaining = await this.connection
      .select({ value: count() })
      .from(applicationAuthProvider)
      .where(eq(applicationAuthProvider.secretKeyVersion, sourceVersion));
    const signingKeyRemaining = await this.connection
      .select({ value: count() })
      .from(applicationJwks)
      .where(eq(applicationJwks.privateKeyKeyVersion, sourceVersion));
    return {
      providers: providerCount,
      signingKeys: signingKeyCount,
      accounts: rows.length,
      factors: factors.length,
      phoneOtps: phoneRows.length,
      deliveries: deliveries.length,
      remaining:
        Number(factorRemaining?.value ?? 0) +
        Number(phoneRemaining?.value ?? 0) +
        Number(deliveryRemaining?.value ?? 0) +
        Number(accountRemaining?.value ?? 0) +
        Number(providerRemaining[0]?.value ?? 0) +
        Number(signingKeyRemaining[0]?.value ?? 0),
    };
  }

  private async requireConfiguration(
    applicationId: string,
  ): Promise<ApplicationAuthConfigurationRecord> {
    const configuration = await this.find(applicationId);
    if (!configuration) {
      throw new Error("Application auth configuration does not exist");
    }
    return configuration;
  }

  private async bumpRevision(applicationId: string): Promise<void> {
    const rows = await updateApplicationPolicy(this.connection, applicationId, {});
    if (rows.length !== 1) {
      throw new Error("Application auth configuration does not exist");
    }
  }
}

function providerSummary(
  record: typeof applicationAuthProvider.$inferSelect & { applicationId: string },
): ApplicationAuthProviderSummary {
  const provider = parseApplicationAuthProviderName(record.provider);
  const scopes = applicationAuthProviderScopesSchema.parse(record.scopesJson);
  if (new Set(scopes).size !== scopes.length) {
    throw new Error("Application auth provider scopes are duplicated");
  }
  assertApplicationSocialProviderScopes(provider, scopes);
  return {
    id: record.id,
    applicationId: record.applicationId,
    provider,
    enabled: record.enabled,
    scopes,
    secretKeyVersion: record.secretKeyVersion,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}
