import { beforeAll, describe, expect, it, jest } from "@jest/globals";
import { registerRbacContribution } from "@zaytra/rbac";
import type { AdminContextClaims } from "@zaytra/request-context";
import type { AuthProvider, AuthorizeParams } from "@zaytra/service-runtime";
import { runWithContext, ServiceContext } from "../../../context/index.js";
import { AuthProvider as NotificationsAuthProvider } from "../../../kernel/Authorizable.js";
import type { NotificationKernelServices } from "../../../kernel/types.js";
import { runtimeDeclaration } from "../../../runtime-declaration.js";
import { NotificationChannelSetEnabledScript } from "../../definition/NotificationChannelSetEnabledScript.js";
import { NOTIFICATIONS_RESOURCE, notificationsAccessErrors } from "../notificationsAccess.js";

const projectId = "6f1c1d5e-8f0a-4c4b-9d55-6d7f3e2a1b01";
const organizationId = "org-1";

function context(hasUser = true, adminContext?: AdminContextClaims): ServiceContext {
  return new ServiceContext({
    requestId: "request-1",
    kernel: {} as never,
    loaders: {} as never,
    project: { id: projectId, organizationId } as never,
    user: hasUser ? ({ id: "user-1" } as never) : undefined,
    adminContext,
  });
}

function provider(allowedDomains: readonly string[]) {
  const authorize = jest.fn(async (params: AuthorizeParams) =>
    allowedDomains.includes(params.domain ?? ""),
  );
  return { provider: { authorize } as unknown as AuthProvider, authorize };
}

/** A verified Admin Context of a member with the given permissions in the project. */
function adminContext(
  permissions: { domain: "org" | `project:${string}`; action: "read" | "write" | "admin" }[],
): AdminContextClaims {
  return {
    user: { id: "user-1" },
    organizationId,
    project: { id: projectId, organizationId },
    permissions: permissions.map((permission) => ({
      ...permission,
      resource: NOTIFICATIONS_RESOURCE,
    })),
    isOrganizationOwner: false,
  } as unknown as AdminContextClaims;
}

describe("notifications settings authorization", () => {
  beforeAll(() => {
    registerRbacContribution("notifications", runtimeDeclaration.contributions!.rbac!);
  });

  it("answers FORBIDDEN with the resource and action when no role grants the action", async () => {
    const { provider: denied, authorize } = provider([]);
    await expect(notificationsAccessErrors(denied, context(), "write")).resolves.toEqual([
      {
        message: `Access denied: ${NOTIFICATIONS_RESOURCE}:write`,
        code: "FORBIDDEN",
        field: undefined,
      },
    ]);
    expect(authorize).toHaveBeenCalledWith({
      subject: "user-1",
      organizationId,
      resource: NOTIFICATIONS_RESOURCE,
      action: "write",
      domain: `project:${projectId}`,
    });
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ domain: "org" }));
  });

  it("SC-n4d3 denies read access granted only in another project", async () => {
    const claims = adminContext([
      { domain: "project:6f1c1d5e-8f0a-4c4b-9d55-6d7f3e2a1b02", action: "read" },
    ]);
    const ctx = context(true, claims);
    const errors = await runWithContext(ctx, () =>
      notificationsAccessErrors(new NotificationsAuthProvider(), ctx, "read"),
    );
    expect(errors).toEqual([
      expect.objectContaining({
        code: "FORBIDDEN",
        message: "Access denied: project.notifications:read",
      }),
    ]);
  });

  it.each([`project:${projectId}`, "org"] as const)(
    "SC-n4d4 allows a read grant in %s",
    async (domain) => {
      const ctx = context(true, adminContext([{ domain, action: "read" }]));
      const errors = await runWithContext(ctx, () =>
        notificationsAccessErrors(new NotificationsAuthProvider(), ctx, "read"),
      );
      expect(errors).toBeNull();
    },
  );

  it("SC-n4c9 lets a caller with a project grant through", async () => {
    const { provider: allowed, authorize } = provider([`project:${projectId}`]);
    await expect(notificationsAccessErrors(allowed, context(), "write")).resolves.toBeNull();
    expect(authorize).toHaveBeenCalledTimes(1);
  });

  it("SC-n4d2 lets an organization admin through without a project role", async () => {
    const { provider: allowed } = provider(["org"]);
    await expect(notificationsAccessErrors(allowed, context(), "write")).resolves.toBeNull();
  });

  it("denies a request without a user", async () => {
    const { provider: allowed, authorize } = provider([`project:${projectId}`, "org"]);
    await expect(notificationsAccessErrors(allowed, context(false), "read")).resolves.toHaveLength(
      1,
    );
    expect(authorize).not.toHaveBeenCalled();
  });

  it("SC-n4d1 grants the resource to the built-in roles", () => {
    const rbac = runtimeDeclaration.contributions?.rbac;
    expect(rbac?.resources).toHaveProperty([NOTIFICATIONS_RESOURCE]);
    expect(rbac?.roleGrants).toEqual({
      organization: { admin: [{ resource: NOTIFICATIONS_RESOURCE, action: "admin" }] },
      project: {
        viewer: [{ resource: NOTIFICATIONS_RESOURCE, action: "read" }],
        manager: [{ resource: NOTIFICATIONS_RESOURCE, action: "read" }],
        admin: [{ resource: NOTIFICATIONS_RESOURCE, action: "admin" }],
      },
    });
  });
});

describe("notification settings scripts", () => {
  beforeAll(() => {
    registerRbacContribution("notifications", runtimeDeclaration.contributions!.rbac!);
  });

  function services() {
    const setChannelEnabled = jest.fn(async (params: object) => ({ ...params }));
    const record = jest.fn(async () => undefined);
    const run = jest.fn(async (operation: () => Promise<unknown>) => operation());
    const fake = {
      repository: {
        txManager: { run },
        settings: { setChannelEnabled },
        audit: { record },
      },
      logger: { error: jest.fn() },
      definitions: { get: () => ({ allowedChannels: ["EMAIL"] }) },
    } as unknown as NotificationKernelServices;
    return { fake, setChannelEnabled, record, run };
  }

  const update = {
    key: "beta.test",
    channel: "EMAIL",
    enabled: true,
    senderEmail: "attacker@example.org",
  } as never;

  it("SC-n4c8 keeps the sender address of a project viewer unchanged", async () => {
    const { fake, setChannelEnabled, record, run } = services();
    const viewer = adminContext([{ domain: `project:${projectId}`, action: "read" }]);
    const result = await runWithContext(context(true, viewer), () =>
      new NotificationChannelSetEnabledScript(fake).run(update),
    );
    expect(result.userErrors).toEqual([
      expect.objectContaining({
        code: "FORBIDDEN",
        message: `Access denied: ${NOTIFICATIONS_RESOURCE}:write`,
      }),
    ]);
    expect(run).not.toHaveBeenCalled();
    expect(setChannelEnabled).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("SC-n4c9 stores the sender address of a project admin", async () => {
    const { fake, setChannelEnabled, record } = services();
    const admin = adminContext([
      { domain: `project:${projectId}`, action: "read" },
      { domain: `project:${projectId}`, action: "write" },
      { domain: `project:${projectId}`, action: "admin" },
    ]);
    const result = await runWithContext(context(true, admin), () =>
      new NotificationChannelSetEnabledScript(fake).run(update),
    );
    expect(result.userErrors).toEqual([]);
    expect(setChannelEnabled).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("SC-n4d2 stores the sender address of an organization admin", async () => {
    const { fake, setChannelEnabled } = services();
    const organizationAdmin = adminContext([{ domain: "org", action: "write" }]);
    const result = await runWithContext(context(true, organizationAdmin), () =>
      new NotificationChannelSetEnabledScript(fake).run(update),
    );
    expect(result.userErrors).toEqual([]);
    expect(setChannelEnabled).toHaveBeenCalledTimes(1);
  });
});
