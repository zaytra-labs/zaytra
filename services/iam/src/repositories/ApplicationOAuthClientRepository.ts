import { InvalidationScope, iamTags } from "@zaytra/cache";
import type { AuthRealm } from "../auth/AuthScope.js";
import { platformBinding } from "../auth/platformBootstrap.js";
import { applicationRealmId, owningApplication } from "./models/auth.js";
import { readyOrganization } from "./organization/organizationReadiness.js";
import { ReadOnly, Transactional, type TransactionManager } from "@zaytra/service-runtime";
import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import {
  APPLICATION_OAUTH_GRANT_TYPES,
  APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
  APPLICATION_OAUTH_RESPONSE_TYPES,
  ACCOUNT_SCOPES,
  LOGIN_SCOPES,
  oauthScopes,
  createApplicationOAuthClientPolicyMetadata,
  hasExactStringValues,
  readApplicationOAuthClientPolicyMetadata,
} from "../auth/applicationOAuthPolicy.js";
import { BaseRepository } from "./BaseRepository.js";
import {
  application,
  applicationAuthConfiguration,
  applicationOauthClientResource as binding,
  applicationOauthResource as resource,
  authRealm,
  authConfiguration,
  applicationOauthClient,
  oauthGrant,
  organization,
} from "./models/index.js";

export interface ActiveApplicationOAuthClientPolicy {
  revision: number;
  clientId: string;
  realmId: string;
  scopes: readonly string[];
  resource: string;
  tokenEndpointAuthMethod: "client_secret_basic";
  public: boolean;
}

export interface ActiveApplicationAuthorizationClient {
  redirectUris: readonly string[];
  scopes: readonly string[];
}

/**
 * Client authentication material for IAM-side checks that run before (or in
 * place of) Better Auth on headless, token, introspection and revocation requests.
 * Only hashes are returned; plaintext secrets are never stored.
 */
export interface ApplicationOAuthClientCredentials extends ActiveApplicationOAuthClientPolicy {
  clientSecretHash: string | null;
  previousClientSecretHash: string | null;
  previousSecretActive: boolean;
  skipConsent: boolean;
}

export interface ApplicationOAuthClientManagementScope {
  organizationId: string;
  applicationId: string;
  resource: string;
  realmEnabled: boolean;
}

export type ManagedApplicationOAuthClientType = "confidential";
export type ManagedApplicationOAuthClientEnvironment = "development" | "production";

/** Secret-free representation used by the administrative domain service. */
export interface ManagedApplicationOAuthClient {
  id: string;
  applicationId: string;
  clientId: string;
  name: string;
  clientType: ManagedApplicationOAuthClientType;
  environment: ManagedApplicationOAuthClientEnvironment;
  redirectUris: readonly string[];
  resourceAudience: string;
  grantTypes: readonly string[];
  responseTypes: readonly string[];
  tokenEndpointAuthMethod: "client_secret_basic";
  requirePKCE: boolean;
  protocolPolicyVersion: number;
  skipConsent: boolean;
  disabled: boolean;
  archived: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface ManagedApplicationOAuthClientPage {
  clients: ManagedApplicationOAuthClient[];
  totalCount: number;
  offset: number;
  limit: number;
  hasNextPage: boolean;
}

// Explicitly project the management view on every page, including its cursor fields.
// The OAuth storage row also contains the current and previous client secrets.
const managedPageFields = [
  "id",
  "realmId",
  "clientId",
  "name",
  "public",
  "environment",
  "redirectUris",
  "resourceAudience",
  "grantTypes",
  "responseTypes",
  "tokenEndpointAuthMethod",
  "requirePKCE",
  "protocolPolicyVersion",
  "skipConsent",
  "disabled",
  "revision",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "createdBy",
  "updatedBy",
] as const;
export const applicationOAuthClientRelayQuery = createRelayQuery(
  createQuery(applicationOauthClient)
    .include([...managedPageFields])
    .maxLimit(100)
    .defaultLimit(20),
  { name: "applicationOAuthClient", tieBreaker: "id" },
);

export type ApplicationOAuthClientRelayInput = InferRelayInput<
  typeof applicationOAuthClientRelayQuery
>;

export type ManagedApplicationOAuthClientConnectionInput = ApplicationOAuthClientRelayInput & {
  applicationId: string;
};

export interface ManagedApplicationOAuthClientConnectionResult {
  edges: Array<{
    cursor: string;
    client: ManagedApplicationOAuthClient;
  }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export interface ListManagedApplicationOAuthClientsInput {
  applicationId: string;
  offset: number;
  limit: number;
  search?: string;
  clientTypes?: readonly ManagedApplicationOAuthClientType[];
  environments?: readonly ManagedApplicationOAuthClientEnvironment[];
  disabled?: boolean;
  archived?: boolean;
  orderBy?: "name" | "createdAt" | "updatedAt";
  orderDirection?: "asc" | "desc";
}

export interface CreateManagedApplicationOAuthClientInput {
  applicationId: string;
  resource: string;
  clientId: string;
  clientSecretHash: string | null;
  name: string;
  clientType: ManagedApplicationOAuthClientType;
  environment: ManagedApplicationOAuthClientEnvironment;
  redirectUris: readonly string[];
  skipConsent: boolean;
  actorId: string;
}

export interface UpdateManagedApplicationOAuthClientInput {
  applicationId: string;
  clientId: string;
  actorId: string;
  patch: {
    name?: string;
    environment?: ManagedApplicationOAuthClientEnvironment;
    redirectUris?: readonly string[];
  };
}

const managedClientSelection = {
  id: applicationOauthClient.id,
  applicationId: owningApplication(applicationOauthClient.realmId),
  clientId: applicationOauthClient.clientId,
  name: applicationOauthClient.name,
  public: applicationOauthClient.public,
  environment: applicationOauthClient.environment,
  redirectUris: applicationOauthClient.redirectUris,
  resourceAudience: applicationOauthClient.resourceAudience,
  grantTypes: applicationOauthClient.grantTypes,
  responseTypes: applicationOauthClient.responseTypes,
  tokenEndpointAuthMethod: applicationOauthClient.tokenEndpointAuthMethod,
  requirePKCE: applicationOauthClient.requirePKCE,
  protocolPolicyVersion: applicationOauthClient.protocolPolicyVersion,
  skipConsent: applicationOauthClient.skipConsent,
  disabled: applicationOauthClient.disabled,
  revision: applicationOauthClient.revision,
  createdAt: applicationOauthClient.createdAt,
  updatedAt: applicationOauthClient.updatedAt,
  deletedAt: applicationOauthClient.deletedAt,
  createdBy: applicationOauthClient.createdBy,
  updatedBy: applicationOauthClient.updatedBy,
} as const;

type ManagedClientRecord = Pick<
  typeof applicationOauthClient.$inferSelect,
  Exclude<keyof typeof managedClientSelection, "applicationId">
> & { applicationId: string };

/**
 * Minimal read boundary used by the public OAuth resource guard.
 *
 * Secret material is deliberately not selected. Active realm, application,
 * organization and the immutable IAM-owned client protocol policy are checked
 * in the same read before a request may reach Better Auth.
 */
export class ApplicationOAuthClientRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  @ReadOnly()
  async findActivePolicy(
    realm: AuthRealm,
    clientId: string,
  ): Promise<ActiveApplicationOAuthClientPolicy | null> {
    if (
      !clientId ||
      clientId.length > 512 ||
      (realm.kind === "platform" && clientId !== platformBinding(realm).clientId)
    ) {
      return null;
    }
    const c = applicationOauthClient;
    const [row] = await this.connection
      .select({
        scheme: c.tokenEndpointAuthMethod,
        revision: c.revision,
        public: c.public,
        protocol: c.protocolPolicyVersion,
        grants: c.grantTypes,
        responses: c.responseTypes,
        metadata: c.metadata,
        scopes: c.scopes,
        allowed: resource.allowedScopes,
        audience: resource.identifier,
        skip: c.skipConsent,
      })
      .from(c)
      .innerJoin(authRealm, eq(authRealm.id, c.realmId))
      .innerJoin(authConfiguration, eq(authConfiguration.realmId, c.realmId))
      .innerJoin(
        binding,
        and(
          eq(binding.realmId, c.realmId),
          eq(binding.clientId, c.clientId),
          eq(binding.resourceId, c.resourceAudience),
        ),
      )
      .innerJoin(
        resource,
        and(eq(resource.realmId, binding.realmId), eq(resource.identifier, binding.resourceId)),
      )
      .where(
        and(
          eq(c.realmId, realm.id),
          eq(c.clientId, clientId),
          eq(c.disabled, false),
          isNull(c.deletedAt),
          eq(c.requirePKCE, true),
          realm.kind === "application"
            ? eq(c.resourceAudience, authConfiguration.resource)
            : undefined,
          eq(authRealm.kind, realm.kind),
          eq(authRealm.enabled, true),
          eq(resource.disabled, false),
          realm.kind === "application"
            ? and(
                eq(authRealm.applicationId, realm.applicationId),
                sql`EXISTS (SELECT 1 FROM iam.application a JOIN iam.organization o ON o.id=a.organization_id
            WHERE a.id=${authRealm.applicationId} AND o.id=${realm.organizationId}
            AND a.deleted_at IS NULL AND o.deleted_at IS NULL AND NOT o.provisioning)`,
              )
            : and(
                isNull(authRealm.applicationId),
                eq(resource.identifier, platformBinding(realm).resource),
              ),
        ),
      );
    if (
      !row ||
      row.protocol !== APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION ||
      !hasExactStringValues(row.grants, APPLICATION_OAUTH_GRANT_TYPES) ||
      !hasExactStringValues(row.responses, APPLICATION_OAUTH_RESPONSE_TYPES) ||
      row.scheme !== "client_secret_basic" ||
      !row.skip ||
      row.public
    ) {
      return null;
    }
    if (realm.kind === "application") {
      const metadata = readApplicationOAuthClientPolicyMetadata(row.metadata ?? undefined, {
        applicationId: realm.applicationId,
        resource: row.audience,
      });
      if (metadata.clientId !== clientId) {
        return null;
      }
    }
    return {
      clientId,
      revision: row.revision,
      realmId: realm.id,
      resource: row.audience,
      public: row.public,
      tokenEndpointAuthMethod: row.scheme,
      scopes: oauthScopes(realm.kind).filter(
        (scope) => row.scopes?.includes(scope) && row.allowed?.includes(scope),
      ),
    };
  }

  @ReadOnly()
  async findCredentials(
    realm: AuthRealm,
    clientId: string,
  ): Promise<ApplicationOAuthClientCredentials | null> {
    const policy = await this.findActivePolicy(realm, clientId);
    if (!policy) {
      return null;
    }
    const c = applicationOauthClient;
    const [record] = await this.connection
      .select({
        clientSecretHash: c.clientSecret,
        previousClientSecretHash: c.previousClientSecret,
        previousSecretActive: sql<boolean>`coalesce(${c.previousClientSecretExpiresAt} > clock_timestamp(), false)`,
        revision: c.revision,
        skipConsent: c.skipConsent,
      })
      .from(c)
      .where(
        and(
          eq(c.realmId, realm.id),
          eq(c.clientId, clientId),
          eq(c.public, policy.public),
          eq(c.revision, policy.revision),
          eq(c.tokenEndpointAuthMethod, policy.tokenEndpointAuthMethod),
          eq(c.disabled, false),
          isNull(c.deletedAt),
        ),
      );
    return record ? { ...policy, ...record } : null;
  }

  @ReadOnly()
  async findActiveAuthorizationClient(
    realm: AuthRealm,
    clientId: string,
  ): Promise<ActiveApplicationAuthorizationClient | null> {
    const policy = await this.findActivePolicy(realm, clientId);
    if (!policy) {
      return null;
    }
    const c = applicationOauthClient;
    const [client] = await this.connection
      .select({
        redirectUris: c.redirectUris,
      })
      .from(c)
      .where(
        and(
          eq(c.realmId, realm.id),
          eq(c.clientId, clientId),
          eq(c.revision, policy.revision),
          eq(c.disabled, false),
          isNull(c.deletedAt),
        ),
      );
    return client
      ? {
          ...client,
          redirectUris: Object.freeze([...client.redirectUris]),
          scopes: Object.freeze(policy.scopes),
        }
      : null;
  }

  @ReadOnly()
  async findManagementScope(
    organizationId: string,
    applicationId: string,
  ): Promise<ApplicationOAuthClientManagementScope | null> {
    const organizationIdResult = z.string().uuid().safeParse(organizationId);
    const applicationIdResult = z.string().uuid().safeParse(applicationId);
    if (!organizationIdResult.success || !applicationIdResult.success) {
      return null;
    }

    const [record] = await this.connection
      .select({
        organizationId: application.organizationId,
        applicationId: application.id,
        resource: applicationAuthConfiguration.resource,
        realmEnabled: applicationAuthConfiguration.realmEnabled,
      })
      .from(application)
      .innerJoin(organization, eq(organization.id, application.organizationId))
      .innerJoin(
        applicationAuthConfiguration,
        eq(applicationAuthConfiguration.applicationId, application.id),
      )
      .where(
        and(
          eq(application.organizationId, organizationIdResult.data),
          eq(application.id, applicationIdResult.data),
          isNull(application.deletedAt),
          readyOrganization,
        ),
      )
      .limit(1);

    return record ?? null;
  }

  @ReadOnly()
  async findManaged(
    applicationId: string,
    clientId: string,
    options: { includeArchived?: boolean } = {},
  ): Promise<ManagedApplicationOAuthClient | null> {
    const conditions: SQL[] = [
      eq(applicationOauthClient.realmId, applicationRealmId(applicationId)),
      eq(applicationOauthClient.clientId, clientId),
    ];
    if (!options.includeArchived) {
      conditions.push(isNull(applicationOauthClient.deletedAt));
    }
    const [record] = await this.connection
      .select(managedClientSelection)
      .from(applicationOauthClient)
      .where(and(...conditions))
      .limit(1);
    return record ? mapManagedClient(record as ManagedClientRecord) : null;
  }

  @ReadOnly()
  async listManaged(
    input: ListManagedApplicationOAuthClientsInput,
  ): Promise<ManagedApplicationOAuthClientPage> {
    const conditions: SQL[] = [
      eq(applicationOauthClient.realmId, applicationRealmId(input.applicationId)),
    ];
    if (input.search) {
      const search = `%${input.search}%`;
      const condition = or(
        ilike(applicationOauthClient.name, search),
        ilike(applicationOauthClient.clientId, search),
      );
      if (condition) {
        conditions.push(condition);
      }
    }
    if (input.clientTypes?.length === 1) {
      conditions.push(eq(applicationOauthClient.public, false));
    }
    if (input.environments?.length) {
      conditions.push(inArray(applicationOauthClient.environment, [...input.environments]));
    }
    if (input.disabled !== undefined) {
      conditions.push(eq(applicationOauthClient.disabled, input.disabled));
    }
    if (input.archived === true) {
      conditions.push(isNotNull(applicationOauthClient.deletedAt));
    } else {
      conditions.push(isNull(applicationOauthClient.deletedAt));
    }

    const where = and(...conditions);
    const direction = input.orderDirection === "asc" ? asc : desc;
    const orderColumn = applicationOauthClient[input.orderBy ?? "updatedAt"];
    const [records, totals] = await Promise.all([
      this.connection
        .select(managedClientSelection)
        .from(applicationOauthClient)
        .where(where)
        .orderBy(direction(orderColumn), direction(applicationOauthClient.clientId))
        .limit(input.limit)
        .offset(input.offset),
      this.connection.select({ value: count() }).from(applicationOauthClient).where(where),
    ]);
    const totalCount = totals[0]?.value ?? 0;
    return {
      clients: records.map((record) => mapManagedClient(record as ManagedClientRecord)),
      totalCount,
      offset: input.offset,
      limit: input.limit,
      hasNextPage: input.offset + records.length < totalCount,
    };
  }

  @ReadOnly()
  async getManagedConnection(
    input: ManagedApplicationOAuthClientConnectionInput,
  ): Promise<ManagedApplicationOAuthClientConnectionResult> {
    const { applicationId, where, orderBy, ...pagination } = input;
    const [policy] = await this.connection
      .select({ realmId: applicationAuthConfiguration.realmId })
      .from(applicationAuthConfiguration)
      .where(eq(applicationAuthConfiguration.applicationId, applicationId));
    if (!policy) {
      throw new Error("Application policy not found");
    }
    const queryScope: ApplicationOAuthClientRelayInput["where"] = {
      _and: [{ realmId: { _eq: policy.realmId } }],
    };
    const executeInput: ApplicationOAuthClientRelayInput = {
      ...pagination,
      select: [...managedPageFields],
      filters: { applicationId },
      where,
      scope: queryScope,
      orderBy: orderBy?.length
        ? orderBy
        : [
            { field: "updatedAt", direction: "desc" },
            { field: "id", direction: "asc" },
          ],
    };
    const [result, totalCount] = await Promise.all([
      applicationOAuthClientRelayQuery.execute(this.connection, executeInput),
      applicationOAuthClientRelayQuery.count(this.connection, {
        where,
        scope: queryScope,
      }),
    ]);
    return {
      edges: result.edges.map((edge) => ({
        cursor: edge.cursor,
        client: mapManagedClient({ ...edge.node, applicationId } as ManagedClientRecord),
      })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }

  @Transactional()
  async createManaged(
    input: CreateManagedApplicationOAuthClientInput,
  ): Promise<ManagedApplicationOAuthClient | null> {
    const id = await this.generateUuidV7();

    const [created] = await this.connection
      .insert(applicationOauthClient)
      .values({
        id,
        realmId: applicationRealmId(input.applicationId),
        clientId: input.clientId,
        clientSecret: input.clientSecretHash,
        disabled: false,
        skipConsent: true,
        // The administrator-managed web client is the application's own server. Account
        // self-service still requires each transaction to request the account scope.
        scopes: [...LOGIN_SCOPES, ...ACCOUNT_SCOPES],
        userId: null,
        name: input.name,
        redirectUris: [...input.redirectUris],
        tokenEndpointAuthMethod: "client_secret_basic",
        grantTypes: [...APPLICATION_OAUTH_GRANT_TYPES],
        responseTypes: [...APPLICATION_OAUTH_RESPONSE_TYPES],
        public: false,
        type: "web",
        requirePKCE: true,
        referenceId: input.applicationId,
        metadata: createApplicationOAuthClientPolicyMetadata({
          applicationId: input.applicationId,
          clientId: input.clientId,
          resource: input.resource,
        }),
        resourceAudience: input.resource,
        protocolPolicyVersion: APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
        environment: input.environment,
        createdBy: input.actorId,
        updatedBy: input.actorId,
      })
      .onConflictDoNothing({
        target: [applicationOauthClient.realmId, applicationOauthClient.resourceAudience],
      })
      .returning(managedClientSelection);
    if (!created) {
      return null;
    }
    await this.connection.insert(binding).values({
      id: await this.generateUuidV7(),
      realmId: applicationRealmId(input.applicationId),
      clientId: created.clientId,
      resourceId: input.resource,
    });
    return mapManagedClient(created as ManagedClientRecord);
  }

  @Transactional()
  async updateManaged(
    input: UpdateManagedApplicationOAuthClientInput,
  ): Promise<ManagedApplicationOAuthClient | null> {
    const patch = input.patch;
    const [updated] = await this.connection
      .update(applicationOauthClient)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.environment !== undefined ? { environment: patch.environment } : {}),
        ...(patch.redirectUris !== undefined ? { redirectUris: [...patch.redirectUris] } : {}),
        updatedBy: input.actorId,
        updatedAt: new Date().toISOString(),
        revision: sql`${applicationOauthClient.revision} + 1`,
      })
      .where(
        and(
          eq(applicationOauthClient.realmId, applicationRealmId(input.applicationId)),
          eq(applicationOauthClient.clientId, input.clientId),
          isNull(applicationOauthClient.deletedAt),
        ),
      )
      .returning(managedClientSelection);
    if (updated) {
      InvalidationScope.touch(iamTags.client(input.clientId));
    }
    return updated ? mapManagedClient(updated as ManagedClientRecord) : null;
  }

  private async invalidatePolicy(applicationId: string, clientId: string) {
    InvalidationScope.touch(iamTags.client(clientId));
    // The policy trigger closes the affected grants in the UPDATE statement.
    // Include concurrent closures since transaction start as a conservative superset.
    const changed = await this.connection
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(
        and(
          eq(oauthGrant.realmId, applicationRealmId(applicationId)),
          eq(oauthGrant.clientId, clientId),
          sql`${oauthGrant.revokedAt} >= transaction_timestamp()`,
        ),
      );
    for (const { id } of changed) {
      InvalidationScope.touch(iamTags.grant(id));
    }
  }

  @Transactional()
  async setManagedEnabled(input: {
    applicationId: string;
    clientId: string;
    enabled: boolean;
    actorId: string;
  }): Promise<ManagedApplicationOAuthClient | null> {
    const [updated] = await this.connection
      .update(applicationOauthClient)
      .set({
        disabled: !input.enabled,
        updatedBy: input.actorId,
        updatedAt: new Date().toISOString(),
        revision: sql`${applicationOauthClient.revision} + 1`,
      })
      .where(
        and(
          eq(applicationOauthClient.realmId, applicationRealmId(input.applicationId)),
          eq(applicationOauthClient.clientId, input.clientId),
          isNull(applicationOauthClient.deletedAt),
        ),
      )
      .returning(managedClientSelection);
    if (updated) {
      await this.invalidatePolicy(input.applicationId, input.clientId);
    }
    return updated ? mapManagedClient(updated as ManagedClientRecord) : null;
  }

  @Transactional()
  async rotateManagedSecret(input: {
    applicationId: string;
    clientId: string;
    clientSecretHash: string;
    /**
     * The replaced secret stays valid for this duration (rotation overlap
     * window); null revokes it together with any earlier previous secret.
     */
    previousSecretValidForMs: number | null;
    actorId: string;
  }): Promise<ManagedApplicationOAuthClient | null> {
    const [updated] = await this.connection
      .update(applicationOauthClient)
      .set({
        previousClientSecret: input.previousSecretValidForMs
          ? sql`${applicationOauthClient.clientSecret}`
          : null,
        previousClientSecretExpiresAt: input.previousSecretValidForMs
          ? sql`clock_timestamp() + ${input.previousSecretValidForMs} * interval '1 millisecond'`
          : null,
        clientSecret: input.clientSecretHash,
        updatedBy: input.actorId,
        updatedAt: new Date().toISOString(),
        revision: sql`${applicationOauthClient.revision} + 1`,
      })
      .where(
        and(
          eq(applicationOauthClient.realmId, applicationRealmId(input.applicationId)),
          eq(applicationOauthClient.clientId, input.clientId),
          eq(applicationOauthClient.public, false),
          isNull(applicationOauthClient.deletedAt),
        ),
      )
      .returning(managedClientSelection);
    if (updated) {
      InvalidationScope.touch(iamTags.client(input.clientId));
    }
    return updated ? mapManagedClient(updated as ManagedClientRecord) : null;
  }
}

function mapManagedClient(record: ManagedClientRecord): ManagedApplicationOAuthClient {
  if (!record.name) {
    throw new Error("Managed OAuth client name is missing");
  }
  const expectedAuthMethod = "client_secret_basic";
  if (record.tokenEndpointAuthMethod !== expectedAuthMethod) {
    throw new Error("Managed OAuth client auth method violates policy");
  }
  return {
    id: record.id,
    applicationId: record.applicationId,
    clientId: record.clientId,
    name: record.name,
    clientType: "confidential",
    environment: record.environment,
    redirectUris: Object.freeze([...record.redirectUris]),
    resourceAudience: record.resourceAudience,
    grantTypes: Object.freeze([...record.grantTypes]),
    responseTypes: Object.freeze([...record.responseTypes]),
    tokenEndpointAuthMethod: expectedAuthMethod,
    requirePKCE: record.requirePKCE,
    protocolPolicyVersion: record.protocolPolicyVersion,
    skipConsent: record.skipConsent,
    disabled: record.disabled,
    archived: record.deletedAt !== null,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archivedAt: record.deletedAt,
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
  };
}
