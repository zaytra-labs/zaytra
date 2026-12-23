import { generateKeyPairSync, randomUUID } from "node:crypto";
import { snapshotRbacCatalog, type Domain, type ResourceName } from "@zaytra/rbac";
import { AuthProvider } from "../kernel/Authorizable.js";
import { runWithContext, type ServiceContext } from "../context/index.js";
import type { IamKernelServices } from "../kernel/types.js";
import { AuthorizeScript, BatchAuthorizeScript } from "../scripts/organization/index.js";
import { accessSnapshot } from "./support/accessSnapshot.js";
import { describe, it, expect, beforeAll } from "@jest/globals";
import { configureCache } from "@zaytra/cache";
import { registerRbacContribution, authorizeAdminContext } from "@zaytra/rbac";
import { AdminContextSigner } from "../../../../infra/federation/plugins/admin-context/AdminContextSigner.js";
import { AdminContextVerifier, parseResolvedAdminAccessContext } from "@zaytra/request-context";
import { AdminContextResolver } from "../api/http/admin-context/AdminContextResolver.js";
import type { Kernel } from "../kernel/Kernel.js";

const projectId = "018f8f6d-7980-7000-9000-000000000001";
const otherProject = "00000000-0000-4000-8000-000000000002";
beforeAll(() => {
  configureCache({ mode: "off" });
  registerRbacContribution("test-billing", {
    resources: {
      "project.test-invoices": { displayName: "Invoices", description: "Invoices" },
      "org.test-billing": { displayName: "Billing", description: "Billing" },
    },
  });
});
const organizationId = randomUUID();
const userId = "user1";
const org = { kind: "org" as const, organizationId };
const project = { kind: "project" as const, organizationId, projectId };
function fixture(options: { owner?: boolean; candidateId?: string } = {}) {
  const snapshot = accessSnapshot(project, {
    ownerId: options.owner ? userId : undefined,
    memberships: [{ userId, organizationId, membershipId: randomUUID() }],
    assignments: [org, project].map((scope) => ({
      scope,
      userId,
      role: "billing",
      assignmentId: randomUUID(),
    })),
    customRoles: [org, project].map((scope) => ({
      scope,
      roleId: randomUUID(),
      name: "billing",
      permissions: [
        {
          resource: (scope.kind === "org" ? "org.test-billing" : "project.test-invoices") as never,
          action: "write",
        },
      ],
    })),
  });
  const resolver = new AdminContextResolver({
    applicationTokenValidation: {
      validateAdminAccessToken: async () => ({
        status: "active",
        realm: { id: "realm" },
        clientId: "zaytra-admin",
        tokenFamilyId: "00000000-0000-4000-8000-000000000003",
        scopes: ["openid"],
        userId: "user1",
        sessionId: "session1",
        expiresAt: new Date(Date.now() + 60_000),
        expirySource: "session",
      }),
    },
    repository: {
      user: {
        findById: async () => ({ id: "user1", name: "User" }),
      },
      project: {
        findContextProject: async () => ({ id: options.candidateId ?? projectId, organizationId }),
      },
      authorization: { readForContext: async () => ({ kind: "ready", snapshot, invites: [] }) },
    },
  } as unknown as Kernel);
  return { resolver, snapshot };
}
function resolver(options: Parameters<typeof fixture>[0] = {}) {
  return fixture(options).resolver;
}
it("SC-rb12 rejects a renamed or replaced candidate even for the owner", async () => {
  const input = { accessToken: "fixture", projectName: "demo" };
  expect(await resolver({ owner: true, candidateId: randomUUID() }).resolve(input)).toBeNull();
  expect(await resolver({ owner: true }).resolve(input)).toMatchObject({
    isOrganizationOwner: true,
    permissions: [],
    project: { id: projectId, organizationId, name: "demo", displayName: "Demo" },
  });
});
describe("Admin Context contributions", () => {
  it("SC-crb1: a regular member gets extension permissions and the action hierarchy", async () => {
    const context = parseResolvedAdminAccessContext(
      await resolver().resolve({ accessToken: "verified-by-fixture", projectName: "demo" }),
    );
    expect(context.isOrganizationOwner).toBe(false);
    for (const action of ["read", "write"] as const) {
      expect(
        authorizeAdminContext(context, {
          domain: `project:${projectId}`,
          resource: "project.test-invoices" as never,
          action,
        }),
      ).toBe(true);
      expect(
        authorizeAdminContext(context, {
          domain: "org",
          resource: "org.test-billing" as never,
          action,
        }),
      ).toBe(true);
    }
    expect(
      authorizeAdminContext(context, {
        domain: `project:${projectId}`,
        resource: "project.test-invoices" as never,
        action: "admin",
      }),
    ).toBe(false);
    expect(
      authorizeAdminContext(context, {
        domain: `project:${otherProject}`,
        resource: "project.test-invoices" as never,
        action: "read",
      }),
    ).toBe(false);
    expect(
      authorizeAdminContext(context, {
        domain: `project:${projectId}`,
        organizationId: "other-org",
        resource: "project.test-invoices" as never,
        action: "read",
      }),
    ).toBe(false);
  });
});

it.each([{ owner: false }, { owner: true }])(
  "SC-crb1 SC-rb23 compares every legal tuple at each boundary, owner=$owner",
  async (flags) => {
    const { snapshot, resolver } = fixture(flags);
    const context = await resolver.resolve({ accessToken: "fixture", projectName: "demo" });
    expect(context).toMatchObject({
      isOrganizationOwner: flags.owner,
    });
    const keys = generateKeyPairSync("ed25519");
    const signed = new AdminContextSigner(
      "test",
      keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    ).sign(context!, "test");
    const verified = new AdminContextVerifier({
      publicKeys: { test: keys.publicKey.export({ type: "spki", format: "pem" }).toString() },
    }).verify(signed);
    const exception = flags.owner;
    const domain = `project:${projectId}` as const;
    const catalog = snapshotRbacCatalog();
    const resources = [...catalog.resources("org"), ...catalog.resources("project")];
    const tuples = (["org", domain] as const).flatMap((d) =>
      (d === "org" ? resources : catalog.resources("project")).flatMap(([resource, definition]) =>
        definition.actions.map((action) => ({
          domain: d,
          resource: resource as ResourceName,
          action,
        })),
      ),
    );
    const expected = tuples.map(
      ({ domain: d, resource, action }) =>
        exception ||
        (action !== "admin" &&
          String(resource) === (d === "org" ? "org.test-billing" : "project.test-invoices")),
    );
    expect(context!.permissions).toEqual(exception ? [] : tuples.filter((_, i) => expected[i]));
    const other = [
      {
        domain: `project:${projectId.toUpperCase()}`,
        resource: "project.test-invoices",
        action: "write",
      },
      { domain: domain.toUpperCase(), resource: "project.test-invoices", action: "write" },
      { domain: "", resource: "project.test-invoices", action: "write" },
      { domain, resource: "project.test-*", action: "write" },
    ];
    const checks = [...tuples, ...other];
    const answers = [...expected, true, false, false, false];
    const readCurrent = async () => ({ kind: "ready", snapshot, invites: [] });
    const services = {
      repository: { authorization: { readCurrent } },
      logger: { error() {} },
    } as unknown as IamKernelServices;
    const single = new AuthorizeScript(services);
    const batch = new BatchAuthorizeScript(services);
    // Include malformed domain spellings to exercise validation at the broker boundary.
    const requests = checks.map((tuple) => ({ ...tuple, userId, domain: tuple.domain as Domain }));
    expect((await batch.run({ organizationId, requests })).results).toEqual(answers);
    const provider = new AuthProvider();
    await runWithContext(
      { adminContext: context, loaders: {} } as unknown as ServiceContext,
      async () => {
        for (const [i, tuple] of checks.entries()) {
          const input = { subject: userId, organizationId, ...tuple };
          expect((await single.run(input)).allowed).toBe(answers[i]);
          expect(authorizeAdminContext(context!, input)).toBe(answers[i]);
          expect(authorizeAdminContext(verified, input)).toBe(answers[i]);
          expect(await provider.authorize(input)).toBe(answers[i]);
        }
      },
    );
    const outside = {
      subject: userId,
      organizationId,
      domain: `project:${otherProject}` as const,
      resource: "project.test-invoices" as never,
      action: "read" as const,
    };
    expect(authorizeAdminContext(context!, outside)).toBe(false);
  },
);
it("SC-rb23 rejects wildcard contributions before publishing a new catalog", () => {
  const before = snapshotRbacCatalog();
  expect(() =>
    registerRbacContribution("fixture-wildcard", {
      resources: { "project.test-*": { displayName: "Invalid", description: "Invalid" } },
    }),
  ).toThrow();
  expect(snapshotRbacCatalog().fingerprint).toBe(before.fingerprint);
});
