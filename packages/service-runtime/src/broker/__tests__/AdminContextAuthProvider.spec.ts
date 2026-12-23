import { describe, expect, it } from "@jest/globals";
import { ServiceLinkedResourceAuthorizationError } from "@zaytra/rbac";
import {
  AdminContextAuthProvider,
  type AdminProviderContext,
} from "../AdminContextAuthProvider.js";

const project = { id: "00000000-0000-4000-8000-000000000001", organizationId: "org" };
const user = { id: "subject" };
const check = { resource: "project.data", action: "read" };
const context: AdminProviderContext = {
  user,
  hasUser: true,
  project,
  hasProject: true,
  adminContext: {
    user,
    organizationId: "org",
    project,
    isOrganizationOwner: false,
    permissions: [{ domain: `project:${project.id}`, resource: "project.data", action: "read" }],
  },
};

describe("AdminContextAuthProvider", () => {
  it("binds the subject and project on every request", async () => {
    let current = context;
    const provider = new AdminContextAuthProvider(
      () => current,
      async () => ({ allowed: false }),
      "projectTenant",
    );
    expect(await provider.authorize(check)).toBe(true);
    for (const extra of [
      { subject: "other" },
      { domain: "org" },
      { organizationName: "org" },
      { action: "admin" },
    ]) {
      expect(await provider.authorize({ ...check, ...extra })).toBe(false);
    }
    current = { ...context, project: { ...project, organizationId: "other" } };
    expect(await provider.authorize(check)).toBe(false);
    current = {
      ...context,
      hasUser: false,
      get user(): never {
        throw new Error("unavailable");
      },
    };
    expect(provider.subject).toBeNull();
    expect(await provider.authorize(check)).toBe(false);
  });

  it("permits organization media without a project and preserves linked resource denials", async () => {
    const resource = { organizationId: "org", resourceKind: "file", resourceId: "file" };
    const provider = new AdminContextAuthProvider(
      () => ({
        ...context,
        hasProject: false,
        get project(): never {
          throw new Error("unavailable");
        },
        adminContext: { ...context.adminContext!, project: null, isOrganizationOwner: true },
      }),
      async () => ({
        allowed: false,
        deniedCode: "RESOURCE_SERVICE_LINKED",
        serviceLinkedDetails: {
          ...resource,
          linkedService: "app",
          linkedOwnerType: "client",
          linkedOwnerId: "id",
        },
      }),
      "projectOrOrganization",
    );
    expect(await provider.authorize({ resource: "org.profile", action: "read" })).toBe(true);
    await expect(
      provider.authorizeProtectedResource({ protectedResource: resource }),
    ).rejects.toBeInstanceOf(ServiceLinkedResourceAuthorizationError);
  });
});
