import { describe, it, expect, beforeAll } from "@jest/globals";
import { configureCache } from "@zaytra/cache";
import { registerRbacContribution, authorizeAdminContext } from "@zaytra/rbac";
import { parseResolvedAdminAccessContext } from "@zaytra/request-context";
import { AdminContextResolver } from "../api/http/admin-context/AdminContextResolver.js";
import type { Kernel } from "../kernel/Kernel.js";

const projectId = "00000000-0000-4000-8000-000000000001";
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
function resolver() {
  return new AdminContextResolver({
    repository: {
      user: {
        parseJwt: async () => ({ success: true, payload: {} }),
        validateVerifiedJwt: async () => ({
          user: { id: "user1", name: "User", admin: false },
          sessionId: "session1",
        }),
      },
      organization: {
        findById: async () => ({ id: "org1" }),
        findMember: async () => ({ isOwner: false }),
        findAssignedRole: async (_org: string, _user: string, domain: string) => ({
          name: "viewer",
          domain,
        }),
      },
      casbin: {
        getPoliciesForRoleInDomain: async (_org: string, _role: string, domain: string) => [
          ["viewer", domain, domain === "org" ? "org.test-billing" : "project.test-*", "write"],
        ],
      },
    },
    getServices: () => ({
      broker: {
        call: async () => ({
          project: {
            id: projectId,
            organizationId: "org1",
            name: "demo",
            displayName: "Demo",
            email: null,
            timezone: "UTC",
            locales: ["en"],
            defaultLocale: "en",
          },
        }),
      },
    }),
  } as unknown as Kernel);
}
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
