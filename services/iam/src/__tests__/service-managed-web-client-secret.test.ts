import { describe, expect, it, jest } from "@jest/globals";
import type { AuthProvider } from "@zaytra/rbac";
import {
  APPLICATION_OAUTH_GRANT_TYPES,
  APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
  APPLICATION_OAUTH_RESPONSE_TYPES,
} from "../auth/applicationOAuthPolicy.js";
import { createApplicationResource } from "../auth/applicationAuthConfiguration.js";
import type {
  ApplicationOAuthClientRepository,
  ManagedApplicationOAuthClient,
} from "../repositories/ApplicationOAuthClientRepository.js";
import type { ApplicationAuthAdminAuditPort } from "../services/ApplicationAuthAdminAuditPort.js";
import {
  ApplicationOAuthClientManagementService,
  CLIENT_SECRET_ROTATION_OVERLAP_MS,
  type ApplicationOAuthClientAdminActor,
} from "../services/ApplicationOAuthClientManagementService.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";

const organizationId = "018f8f6d-7980-7000-9000-000000000001";
const applicationId = "018f8f6d-7980-7000-9000-000000000010";
const resource = createApplicationResource(applicationId);

const serviceActor: ApplicationOAuthClientAdminActor = Object.freeze({
  id: "owner-service",
  requestId: "broker-request",
  type: "external_service",
});

function webClient(
  overrides: Partial<ManagedApplicationOAuthClient> = {},
): ManagedApplicationOAuthClient {
  return {
    id: "018f8f6d-7980-7000-9000-000000000100",
    applicationId,
    clientId: "web-client",
    name: "Web client",
    clientType: "confidential",
    environment: "production",
    redirectUris: ["https://app.example.com/auth/callback"],
    postLogoutRedirectUris: ["https://app.example.com/"],
    resourceAudience: resource,
    grantTypes: [...APPLICATION_OAUTH_GRANT_TYPES],
    responseTypes: [...APPLICATION_OAUTH_RESPONSE_TYPES],
    tokenEndpointAuthMethod: "client_secret_basic",
    requirePKCE: true,
    protocolPolicyVersion: APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
    skipConsent: true,
    headlessEnabled: true,
    enableEndSession: true,
    disabled: false,
    archived: false,
    revision: 1,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    archivedAt: null,
    createdBy: "platform-user",
    updatedBy: "platform-user",
    ...overrides,
  };
}

function setup(clients: ManagedApplicationOAuthClient[] = [webClient()]) {
  const codec = new OAuthClientSecretCodec();
  const repository = {
    findManagementScope: jest.fn(async () => ({
      organizationId,
      applicationId,
      resource,
      realmEnabled: true,
    })),
    listManaged: jest.fn(async (_input: unknown) => ({
      clients,
      totalCount: clients.length,
      offset: 0,
      limit: 2,
      hasNextPage: false,
    })),
    findManaged: jest.fn(async (_applicationId: string, clientId: string) => {
      return clients.find((client) => client.clientId === clientId) ?? null;
    }),
    rotateManagedSecret: jest.fn(
      async (input: {
        clientId: string;
        clientSecretHash: string;
        previousSecretExpiresAt: Date | null;
        actorId: string;
      }) => {
        const current = clients.find((client) => client.clientId === input.clientId);
        return current ? { ...current, revision: current.revision + 1 } : null;
      },
    ),
  };
  const authorizer = { authorize: jest.fn(async (_params: unknown) => false) };
  const audit = { append: jest.fn(async (_record: unknown) => undefined) };
  const invalidation = {
    invalidate: jest.fn(async (_applicationId: string, _clientId: string) => undefined),
  };
  const service = new ApplicationOAuthClientManagementService(
    repository as unknown as ApplicationOAuthClientRepository,
    { run: (callback) => callback() },
    authorizer as unknown as AuthProvider,
    audit as unknown as ApplicationAuthAdminAuditPort,
    invalidation,
    codec,
  );
  return { service, repository, authorizer, audit, invalidation, codec };
}

describe("service-managed web OAuth client", () => {
  it("rotates the web client secret at the trusted boundary without platform RBAC", async () => {
    const { service, repository, authorizer, audit, invalidation, codec } = setup();

    const result = await service.rotateServiceManagedWebClientSecret(
      { organizationId, applicationId },
      serviceActor,
    );

    expect(authorizer.authorize).not.toHaveBeenCalled();
    // Confidential clients an administrator adds to the application are not service-managed.
    expect(repository.listManaged).toHaveBeenCalledWith(
      expect.objectContaining({ clientTypes: ["confidential"], headlessEnabled: true }),
    );
    expect(result.client.clientId).toBe("web-client");
    expect(result.client.tokenEndpointAuthMethod).toBe("client_secret_basic");
    expect(result.clientSecret).toEqual(expect.any(String));
    const [rotation] = repository.rotateManagedSecret.mock.calls[0]!;
    expect(rotation.actorId).toBe("owner-service");
    expect(rotation.previousSecretExpiresAt!.getTime() - Date.now()).toBeGreaterThan(
      CLIENT_SECRET_ROTATION_OVERLAP_MS - 60_000,
    );
    expect(result.client.headlessEnabled).toBe(true);
    expect(rotation.clientSecretHash).not.toBe(result.clientSecret);
    expect(codec.verify(result.clientSecret, rotation.clientSecretHash)).toBe(true);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "oauth_client_secret_rotate",
        outcome: "success",
        actorType: "external_service",
        actorId: "owner-service",
        targetId: "web-client",
      }),
    );
    expect(JSON.stringify(audit.append.mock.calls)).not.toContain(result.clientSecret);
    expect(invalidation.invalidate).toHaveBeenCalledWith(applicationId, "web-client");
  });

  it("revokes the previous secret immediately when asked", async () => {
    const { service, repository } = setup();

    await service.rotateServiceManagedWebClientSecret(
      { organizationId, applicationId },
      serviceActor,
      { revokePrevious: true },
    );

    const [rotation] = repository.rotateManagedSecret.mock.calls[0]!;
    expect(rotation.previousSecretExpiresAt).toBeNull();
  });

  it("gives admin-managed clients no overlap window", async () => {
    const { service, repository, authorizer } = setup();
    authorizer.authorize.mockResolvedValue(true);

    await service.rotateSecret(
      { organizationId, applicationId, clientId: "web-client" },
      { id: "platform-user", requestId: "admin-request" },
    );

    const [rotation] = repository.rotateManagedSecret.mock.calls[0]!;
    expect(rotation.previousSecretExpiresAt).toBeNull();
  });

  it.each([
    ["no confidential client", []],
    ["an ambiguous client set", [webClient(), webClient({ clientId: "second-client" })]],
  ])("fails closed and audits when the realm has %s", async (_label, clients) => {
    const { service, repository, audit, invalidation } = setup(clients);

    await expect(
      service.rotateServiceManagedWebClientSecret({ organizationId, applicationId }, serviceActor),
    ).rejects.toMatchObject({ code: "OAUTH_CLIENT_NOT_FOUND" });

    expect(repository.rotateManagedSecret).not.toHaveBeenCalled();
    expect(invalidation.invalidate).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "oauth_client_secret_rotate",
        outcome: "failure",
        reasonCategory: "client_not_found",
      }),
    );
  });

  it("rejects rotation of a disabled web client", async () => {
    const { service, repository } = setup([webClient({ disabled: true })]);

    await expect(
      service.rotateServiceManagedWebClientSecret({ organizationId, applicationId }, serviceActor),
    ).rejects.toMatchObject({ code: "OAUTH_CLIENT_DISABLED" });
    expect(repository.rotateManagedSecret).not.toHaveBeenCalled();
  });

  it("returns a secret-free projection of the web client", async () => {
    const { service, repository } = setup();

    const client = await service.getServiceManagedWebClient({ organizationId, applicationId });

    expect(repository.listManaged).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId, clientTypes: ["confidential"], archived: false }),
    );
    expect(client).toMatchObject({
      clientId: "web-client",
      clientType: "confidential",
      redirectUris: ["https://app.example.com/auth/callback"],
    });
    expect(client).not.toHaveProperty("clientSecret");
  });

  it("keeps platform RBAC on the admin rotation path", async () => {
    const { service, authorizer, repository } = setup();

    await expect(
      service.rotateSecret(
        { organizationId, applicationId, clientId: "web-client" },
        { id: "platform-user", requestId: "admin-request" },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(authorizer.authorize).toHaveBeenCalled();
    expect(repository.rotateManagedSecret).not.toHaveBeenCalled();
  });
});
