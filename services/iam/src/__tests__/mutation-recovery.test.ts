import { accountExecution, tenantExecution } from "./support/workflowExecution.js";
import { eventReply } from "./support/eventReply.js";
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, jest } from "@jest/globals";
import { registerAuditContract } from "@zaytra/event-contracts";
import * as runtime from "@zaytra/service-runtime";
import { runtimeDeclaration } from "../runtime-declaration.js";

for (const { eventType, ...policy } of runtimeDeclaration.contributions?.auditContracts ?? []) {
  registerAuditContract(eventType, { service: runtimeDeclaration.service, ...policy });
}

// Model a single execution with multiple projects. On worker restart only completed
// steps return recorded values. Entry-point policy decorators remain active.
const completed = new Map<string, unknown>();
// DBOS records every call of a step on its own, in the order of the calls.
const calls = new Map<string | symbol, number>();
const receipts = new Map<string, { value: unknown }>();
const repository = {
  commandResults: {
    application: async (subject: unknown, positions: number[], groupId = "aggregate") => ({
      subject,
      positions,
      groupId,
      applicationSequence: "1",
      appliedAt: "2026-01-01T00:00:00.000Z",
    }),
    async read(ctx: runtime.WorkflowExecutionContext, key: string) {
      return receipts.get(ctx.commandId + ":" + key);
    },
    async once(ctx: runtime.WorkflowExecutionContext, key: string, write: () => Promise<unknown>) {
      const id = ctx.commandId + ":" + key;
      if (!receipts.has(id)) {
        receipts.set(id, { value: await write() });
      }
      return receipts.get(id)!.value;
    },
  },
  organization: { assertCancellable: jest.fn() },
  project: { assertCancellable: jest.fn(), cancelProvisioning: jest.fn() },
};
beforeEach(() => {
  completed.clear();
  receipts.clear();
  jest.clearAllMocks();
});
function checkpoint(): MethodDecorator {
  return (_target, key, descriptor: PropertyDescriptor) => {
    const perform = descriptor.value;
    descriptor.value = async function (...args: unknown[]) {
      const call = (calls.get(key) ?? 0) + 1;
      calls.set(key, call);
      const checkpointKey = String(key) + ":" + call;
      if (completed.has(checkpointKey)) {
        return completed.get(checkpointKey);
      }
      const result = await perform.apply(this, args);
      completed.set(checkpointKey, result);
      return result;
    };
  };
}

jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  retryDurableOperation: (work: () => Promise<unknown>) => work(),
  DBOS: { workflowID: "organization-delete", sleep: jest.fn(async () => {}) },
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  Workflow: (name: string) => (target: object, key: string, descriptor: PropertyDescriptor) => {
    Reflect.defineMetadata(runtime.WORKFLOW_METADATA_KEY, { name }, target, key);
    const run = descriptor.value;
    descriptor.value = function (...args: unknown[]) {
      calls.clear();
      return run.apply(this, args);
    };
  },
  createTransactionalStep: checkpoint,
  SideEffectStep: checkpoint,
  WorkflowStep: checkpoint,
  commitWorkflowCompensations: jest.fn(),
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: Symbol("Kernel") }));

const { PurgeTenantWorkflow } = await import("../workflows/lifecycle/PurgeTenantWorkflow.js");
const { ProjectUpdateWorkflow } =
  await import("../workflows/project-update/ProjectUpdateWorkflow.js");
const { ProjectUpdateScript } =
  await import("../workflows/project-update/scripts/ProjectUpdateScript.js");
const { ProjectCreateWorkflow } =
  await import("../workflows/project-create/ProjectCreateWorkflow.js");
const { ProjectCreateScript } =
  await import("../workflows/project-create/scripts/ProjectCreateScript.js");
const { ProjectProvisioningGuardScript } =
  await import("../workflows/project-create/scripts/ProjectProvisioningScripts.js");
const { bindMutationPolicy, mutationPolicies } =
  await import("../workflows/mutationAuthorization.js");

const organizationId = randomUUID();
const projectId = randomUUID();
const userId = randomUUID();
const execution = tenantExecution(userId, organizationId);

it.each(["organization", "project"] as const)(
  "SC-od21 SC-og48 SC-mpc7 SC-pd47 drains %s Media and resumes only unconfirmed effects",
  async (kind) => {
    const projects = kind === "project" ? [projectId] : [projectId, randomUUID()].sort();
    const job = {
      organizationId,
      requestId: randomUUID(),
      generation: 1,
      ...(kind === "project" ? { projectId } : {}),
    };
    const ctx = {
      callerService: "iam",
      scope: { kind: "instance" as const, instanceId: "test" },
      commandId: randomUUID(),
      requestHash: "purge",
    };
    const kernel = {
      workflow: { instanceId: "test" },
      repository: {
        ...repository,
        txManager: { getConnection: () => ({ execute: async () => ({ rows: [] }) }) },
      },
    };
    const effects: string[] = [];
    let closing = true;
    let interrupted = true;
    const call = jest.fn(async (name: string) => {
      effects.push(name);
      if (name === "media.deleteAssetGroup" && closing) {
        closing = false;
        return { userErrors: [{ code: "MEDIA_CLOSING" }] };
      }
      if (name === "media.entityDeleted" && interrupted) {
        interrupted = false;
        throw Error("worker stopped");
      }
      return { userErrors: [], closed: true, unlinkedCount: 0 };
    });
    const applications = await Promise.all(
      projects.map((id) =>
        repository.commandResults.application({ type: "Project", id }, [0], "project:" + id),
      ),
    );
    const runWorkflow = jest.fn(async (...args: unknown[]) => {
      const [name, payload] = args;
      if (name === "events.emit") {
        effects.push((payload as { eventType: string }).eventType);
        return eventReply(...args);
      }
      expect(name).toBe("iam.purgeStep");
      const { phase } = payload as { phase: string };
      effects.push(phase);
      return phase === "release" ? { projects, applications } : { projects };
    });
    const run = () =>
      new PurgeTenantWorkflow({ call, runWorkflow } as never, kernel as never).run({ job }, ctx);

    await expect(run()).rejects.toThrow("worker stopped");
    expect(effects).toEqual([
      "claim",
      "media.deleteAssetGroup",
      "media.deleteAssetGroup",
      "media.entityDeleted",
    ]);
    completed.clear(); // Repeat with only the service's durable receipts.
    await run();
    expect(effects).toEqual([
      "claim",
      "media.deleteAssetGroup",
      "media.deleteAssetGroup",
      "media.entityDeleted",
      "claim",
      "media.entityDeleted",
      ...(kind === "project"
        ? []
        : [
            "media.deleteAssetGroup",
            "media.entityDeleted",
            "media.closeLogoOwner",
            "media.deleteAssetGroup",
            "media.entityDeleted",
          ]),
      "release",
      ...projects.map(() => "projectDeleted"),
      "finish",
    ]);
    for (const id of projects) {
      expect(runWorkflow).toHaveBeenCalledWith(
        "events.emit",
        expect.objectContaining({
          eventType: "projectDeleted",
          payload: { projectId: id, organizationId },
          audit: expect.objectContaining({
            applications: [
              expect.objectContaining({
                groupId: "project:" + id,
                subject: { type: "Project", id },
              }),
            ],
          }),
        }),
        expect.anything(),
        expect.anything(),
      );
    }
    const before = call.mock.calls.length;
    completed.clear();
    await run();
    expect(call).toHaveBeenCalledTimes(before);
    expect(effects.filter((s) => s === "projectDeleted")).toHaveLength(projects.length);
  },
);

it("BR-q4d8 binds every replay to the actor, organization and selected project", () => {
  const target = { organizationId, projectId, userId };
  const check = (context?: runtime.WorkflowExecutionContext) =>
    bindMutationPolicy(mutationPolicies.projectUpdate, target, context);
  expect(() => check()).toThrow(runtime.AuthorizationError);
  expect(() => check({ callerService: "iam", scope: execution.scope })).toThrow(
    runtime.AuthorizationError,
  );
  const projectExecution = tenantExecution(userId, organizationId, projectId);
  const scope = projectExecution.authorization;
  for (const field of ["subject", "organizationId", "projectId"]) {
    expect(() =>
      check({ ...projectExecution, authorization: { ...scope, [field]: randomUUID() } }),
    ).toThrow(runtime.AuthorizationError);
  }
  expect(check(projectExecution)).toMatchObject({
    subject: userId,
    organizationId,
    domain: `project:${projectId}`,
    resource: "project.profile",
    action: "write",
  });
});

it("unchanged updates allocate no application sequence", async () => {
  const context = {
    organizationId,
    projectId,
    userId,
    requestId: "unchanged",
    requestTimestamp: 123,
    locale: "en",
  };
  const application = jest.fn();
  const local = {
    repository: { ...repository, commandResults: { ...repository.commandResults, application } },
    runWithWorkflowContext: (_ctx: unknown, work: () => Promise<unknown>) => work(),
    runScript: jest.fn<() => Promise<unknown>>(),
  };
  const signed = {
    commandId: randomUUID(),
    requestHash: "unchanged",
    ...tenantExecution(userId, organizationId, projectId),
  };
  const broker = { runWorkflow: jest.fn(), call: jest.fn() };
  const unchanged = { projectId, applied: false, userErrors: [] };
  local.runScript.mockResolvedValueOnce({ result: unchanged, changes: [] });
  await expect(
    new ProjectUpdateWorkflow(broker as never, local as never).run(
      {
        ...context,
        identity: { name: "test-shop", displayName: "Test shop" },
      },
      signed,
    ),
  ).resolves.toEqual(unchanged);
  expect(application).not.toHaveBeenCalled();
  expect(broker.runWorkflow).not.toHaveBeenCalled();
  expect(broker.call).not.toHaveBeenCalled();
});

it("SC-p7a2 restores the project context and resumes publication without repeating the committed update", async () => {
  const context = {
    organizationId,
    projectId,
    userId,
    requestId: "update",
    requestTimestamp: 123,
    locale: "en",
  };
  const input = { ...context, identity: { name: "test-shop", displayName: "Test shop" } };
  const signed = {
    commandId: randomUUID(),
    requestHash: "update",
    ...tenantExecution(userId, organizationId, projectId),
  };
  const result = { projectId, applied: true, userErrors: [] };
  const runWithWorkflowContext = jest.fn(
    (_context: unknown, work: () => Promise<unknown>, _signed: unknown) => work(),
  );
  const runScript = jest.fn(async (_script: unknown, _params: unknown, _context: unknown) => ({
    result,
    changes: [{ path: "displayName", kind: "SET", after: { state: "OMITTED" } }],
  }));
  const runWorkflow = jest.fn(eventReply).mockRejectedValueOnce(new Error("worker stopped"));
  const run = () =>
    new ProjectUpdateWorkflow(
      { runWorkflow } as never,
      { repository, runScript, runWithWorkflowContext } as never,
    ).run(input, signed);

  await expect(run()).rejects.toThrow("worker stopped");
  await expect(run()).resolves.toEqual(result);
  expect(runWithWorkflowContext).toHaveBeenCalledTimes(2);
  expect(runWithWorkflowContext).toHaveBeenLastCalledWith(context, expect.any(Function), signed);
  expect(runScript).toHaveBeenCalledTimes(1);
  expect(runScript).toHaveBeenCalledWith(
    ProjectUpdateScript,
    expect.objectContaining({
      context,
      identity: input.identity,
      access: expect.objectContaining({ subject: userId, domain: `project:${projectId}` }),
    }),
    context,
  );
  expect(runWorkflow).toHaveBeenCalledTimes(2);
  expect(runWorkflow.mock.calls[1]).toEqual(runWorkflow.mock.calls[0]);
});

it("SC-h7q2 never provisions again after a lost response and committed cancellation", async () => {
  const input = {
    organizationId,
    userId,
    requestId: "create",
    requestTimestamp: 123,
    locale: "en",
    identity: { name: "test-shop", displayName: "Test shop", status: "active" as const },
  };
  let closed = false;
  const runScript = jest.fn(
    async (script: unknown, _params: unknown, context: { projectId: string }) => {
      if (script === ProjectCreateScript) {
        return { projectId: context.projectId, applied: true, userErrors: [] };
      }
      expect(script).toBe(ProjectProvisioningGuardScript);
      if (closed) {
        throw new Error("Organization was deleted during Media provisioning");
      }
    },
  );
  const kernel = {
    repository,
    runWithWorkflowContext: (_context: unknown, work: () => Promise<unknown>) => work(),
    runScript,
  };
  const call = jest.fn(async (..._args: unknown[]) => {
    if (_args[0] === "media.removeProjectAssetGroup") {
      return { userErrors: [] };
    }
    throw new Error("lost response");
  });
  const run = () =>
    new ProjectCreateWorkflow({ call } as never, kernel as never).run(input, {
      ...execution,
      commandId: "create",
      requestHash: "create",
    });
  await expect(run()).rejects.toThrow("lost response");
  const allocated = completed.get("allocate:1");
  closed = true;
  completed.clear();
  await expect(run()).rejects.toThrow("Project provisioning cancelled");
  expect(repository.project.cancelProvisioning).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledTimes(2);
  expect(call).toHaveBeenLastCalledWith(
    "media.removeProjectAssetGroup",
    expect.objectContaining({ projectId: allocated, provisionId: "create" }),
  );
  expect(call).toHaveBeenCalledWith("media.provisionProjectAssetGroup", {
    organizationId,
    userId,
    projectId: allocated,
    provisionId: "create",
  });
  expect(runScript.mock.calls.map(([script]) => script)).toEqual([
    ProjectCreateScript,
    ProjectProvisioningGuardScript,
  ]);
});

const { UserUpdateProfileWorkflow } =
  await import("../workflows/user-update-profile/UserUpdateProfileWorkflow.js");
const { UserUpdateProfileReadScript } =
  await import("../workflows/user-update-profile/scripts/UserUpdateProfileReadScript.js");

it.each([true, false])(
  "SC-up24 retains the correct Media avatar reference when profile save succeeds: %s",
  async (success) => {
    const previous = randomUUID();
    const next = randomUUID();
    const links: string[] = [];
    const broker = {
      call: async (method: string, input: { role: string; fileId: string }) => {
        expect(input.role).toBe("avatar");
        links.push(method + "/" + input.fileId);
        return { success: true, code: "LINKED" };
      },
    };
    const kernel = {
      repository,
      applicationTokenValidation: { verifyWorkflowGrant: async () => true },
      runWithWorkflowContext: (_context: unknown, run: () => Promise<unknown>) => run(),
      runScript: async (script: unknown) =>
        script === UserUpdateProfileReadScript
          ? { found: true, avatar: { fileId: previous, attachmentId: "original" } }
          : {
              userId: success ? userId : undefined,
              userErrors: success ? [] : [{ code: "UPDATE_FAILED" }],
            },
    };
    const workflow = new UserUpdateProfileWorkflow(broker as never, kernel as never);
    await workflow.run(
      { image: next, context: { requestId: "req", requestTimestamp: 1, locale: "en" } },
      accountExecution(userId, randomUUID()),
    );
    expect(links).toEqual([
      "media.fileLink/" + next,
      "media.fileUnlink/" + (success ? previous : next),
    ]);
  },
);

it("SC-up26 SC-m0c1 restores a profile receipt after a worker stops before avatar cleanup", async () => {
  const previous = randomUUID();
  const next = randomUUID();
  const calls: string[] = [];
  let interrupted = false;
  const call = jest.fn(async (action: string, input: { fileId: string }) => {
    calls.push(action + "/" + input.fileId);
    if (action === "media.fileUnlink" && !interrupted) {
      interrupted = true;
      throw new Error("worker stopped");
    }
    return { success: true, code: "LINKED" };
  });
  const result = { userId, userErrors: [] };
  const runScript = jest.fn(async (script: unknown, params: { userId: string }) => {
    expect(params.userId).toBe(userId);
    return script === UserUpdateProfileReadScript
      ? { found: true, avatar: { fileId: previous, attachmentId: "original" } }
      : result;
  });
  const verifyWorkflowGrant = jest.fn(async () => true);
  const kernel = {
    repository,
    runScript,
    applicationTokenValidation: { verifyWorkflowGrant },
    runWithWorkflowContext: (context: unknown, work: () => Promise<unknown>) => {
      expect(context).toEqual({ requestId: "req", requestTimestamp: 1, locale: "en", userId });
      return work();
    },
  };
  const ctx = accountExecution(userId, randomUUID());
  const run = () =>
    new UserUpdateProfileWorkflow({ call } as never, kernel as never).run(
      {
        image: next,
        context: { requestId: "req", requestTimestamp: 1, locale: "en" },
      },
      ctx,
    );
  await expect(run()).rejects.toThrow("worker stopped");
  completed.clear();
  verifyWorkflowGrant.mockResolvedValue(false);
  await expect(run()).resolves.toEqual(result);
  completed.clear();
  await expect(run()).resolves.toEqual(result);
  expect(verifyWorkflowGrant).toHaveBeenCalledTimes(1);
  expect(runScript).toHaveBeenCalledTimes(2);
  expect(calls).toEqual([
    "media.fileLink/" + next,
    "media.fileUnlink/" + previous,
    "media.fileUnlink/" + previous,
  ]);
});

it.each([true, false])(
  "SC-up27 preserves a reattached avatar when replaying cleanup (first unlink applied: %s)",
  async (applied) => {
    const original = { fileId: randomUUID(), attachmentId: randomUUID() };
    let current = original;
    const refs = new Map([[original.attachmentId, original.fileId]]);
    let interrupt = true;
    const broker = {
      async call(action: string, ref: typeof original) {
        if (action === "media.fileLink") {
          refs.set(ref.attachmentId, ref.fileId);
        } else {
          expect(action).toBe("media.fileUnlink");
          if (applied || !interrupt) {
            refs.delete(ref.attachmentId);
          }
          if (interrupt) {
            interrupt = false;
            throw new Error("worker stopped");
          }
        }
        return { success: true, code: "LINKED" };
      },
    };
    const kernel = {
      repository,
      applicationTokenValidation: { verifyWorkflowGrant: async () => true },
      runWithWorkflowContext: (_context: unknown, run: () => Promise<unknown>) => run(),
      runScript: async (script: unknown, params: { avatar?: typeof original }) => {
        if (script === UserUpdateProfileReadScript) {
          return { found: true, avatar: current };
        }
        if (params.avatar !== undefined) {
          current = params.avatar;
        }
        return { userId, userErrors: [] };
      },
    };
    const run = (image: string, commandId: string) => {
      completed.clear();
      return new UserUpdateProfileWorkflow(broker as never, kernel as never).run(
        { image, context: { requestId: "req", requestTimestamp: 1, locale: "en" } },
        accountExecution(userId, commandId),
      );
    };
    const next = randomUUID();
    const replace = randomUUID();
    const restore = randomUUID();
    await expect(run(next, replace)).rejects.toThrow("worker stopped");
    await run(original.fileId, restore);
    await run(original.fileId, randomUUID());
    await run(next, replace);
    expect(current).toEqual({ fileId: original.fileId, attachmentId: restore });
    expect(refs).toEqual(new Map([[restore, original.fileId]]));
  },
);

it("SC-up12 rejects a tenant identity before attempting an account write", async () => {
  const workflow = new UserUpdateProfileWorkflow({} as never, {} as never);
  const input = {
    firstName: "First",
    context: { requestId: "request", requestTimestamp: 1, locale: "en" },
  };
  await expect(
    workflow.run(input, { ...execution, commandId: "cmd", requestHash: "hash" }),
  ).resolves.toMatchObject({ userErrors: [{ code: "UNAUTHENTICATED" }] });
});

const { OrganizationCreateWorkflow } =
  await import("../workflows/organization-create/OrganizationCreateWorkflow.js");
const {
  OrganizationCreateScript,
  OrganizationFinishProvisioningScript,
  OrganizationCreateCompensateScript,
} = await import("../workflows/organization-create/scripts/index.js");
const firstOrganization = {
  name: "first-store",
  displayName: "First Store",
  context: { requestId: "first-request", requestTimestamp: 123, locale: "en" },
};

it("SC-oc12 rejects anonymous organization creation before ID allocation", async () => {
  const workflow = new OrganizationCreateWorkflow({} as never, {} as never);
  const result = await workflow.run(firstOrganization);
  expect(result).toMatchObject({ organization: null, userErrors: [{ code: "UNAUTHORIZED" }] });
  expect(receipts.size).toBe(0);
});

function provisionFixture() {
  const ctx = accountExecution(userId, randomUUID());
  const reserve = jest.fn(async (id: string) => ({
    id,
    initialProfile: "free",
    name: firstOrganization.name,
  }));
  const activate = jest.fn(async (id: string) => ({
    id,
    initialProfile: "free",
    name: firstOrganization.name,
  }));
  const cancel = jest.fn(async (_id: string) => undefined);
  const kernel = {
    workflow: { instanceId: ctx.scope.instanceId },
    // The pending row exists and no organization snapshot has been installed yet.
    repository: {
      ...repository,
      txManager: { getConnection: () => ({ execute: async () => ({ rows: [{}] }) }) },
    },
    runWithWorkflowContext: (_context: unknown, run: () => Promise<unknown>) => run(),
    runScript: async (script: unknown, { organizationId: id }: { organizationId: string }) => {
      if (script === OrganizationCreateScript) {
        return { organization: await reserve(id), userErrors: [] };
      }
      if (script === OrganizationFinishProvisioningScript) {
        return activate(id);
      }
      if (script === OrganizationCreateCompensateScript) {
        return cancel(id);
      }
      throw Error("Unexpected provisioning step");
    },
  };
  const call = jest.fn(async (_name: string, input: { ownerId: string }) => ({
    assetGroup: { ownerType: "organization", ownerId: input.ownerId },
    userErrors: [],
  }));
  const change = jest.fn(async (kind: string, target: string, _key: string): Promise<unknown> =>
    kind === "cancel" ? {} : initialPolicy(target),
  );
  const publish = jest.fn(eventReply);
  const runWorkflow = async (...args: unknown[]) => {
    if (args[0] === "events.emit") {
      return publish(...args);
    }
    expect(args[0]).toBe("operations.applyEntitlements");
    const request = args[1] as { change: { kind: string; target: string; commandKey: string } };
    const { kind, target, commandKey } = request.change;
    return change(kind, target, commandKey);
  };
  const restart = () => {
    completed.clear();
    return new OrganizationCreateWorkflow({ call, runWorkflow } as never, kernel as never).run(
      firstOrganization,
      ctx,
    );
  };
  return { ctx, reserve, activate, cancel, call, change, publish, restart };
}
function initialPolicy(target: string) {
  return {
    iam: {
      scope: "organization",
      target,
      service: "iam",
      revision: 1,
      limits: {
        "iam.projects": { kind: "GAUGE", unit: "count", mode: "HARD", value: 5 },
        "iam.members": { kind: "GAUGE", unit: "count", mode: "UNLIMITED", value: null },
      },
    },
  };
}

it.each(["UNKNOWN_PROFILE", "INVALID_GAUGE", "VALUE_ABOVE_CEILING"])(
  "releases a reservation exactly once after %s",
  async (rejection) => {
    const f = provisionFixture();
    f.change.mockResolvedValueOnce({ rejection });
    const failure = { organization: null, userErrors: [{ code: rejection }] };
    await expect(f.restart()).resolves.toMatchObject(failure);
    await expect(f.restart()).resolves.toMatchObject(failure);
    expect(f.reserve).toHaveBeenCalledTimes(1);
    const id = f.reserve.mock.calls[0]![0];
    expect(f.change.mock.calls).toEqual([
      ["provision", id, f.ctx.commandId],
      ["cancel", id, f.ctx.commandId],
    ]);
    expect(f.cancel).toHaveBeenCalledTimes(1);
    expect(f.cancel).toHaveBeenCalledWith(id);
    expect(f.call.mock.calls.map(([name]) => name)).toEqual(["media.deleteAssetGroup"]);
    expect(f.activate).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  },
);

it("SC-oc22 reuses the provisioning identity after an unconfirmed assignment", async () => {
  const f = provisionFixture();
  f.change.mockRejectedValueOnce(new Error("reply lost"));
  await expect(f.restart()).rejects.toThrow("reply lost");
  expect(f.cancel).not.toHaveBeenCalled();
  expect(f.call).not.toHaveBeenCalled();
  const id = f.reserve.mock.calls[0]![0];
  await expect(f.restart()).resolves.toMatchObject({ organization: { id }, userErrors: [] });
  expect(f.change.mock.calls).toEqual(Array(2).fill(["provision", id, f.ctx.commandId]));
  expect(f.reserve).toHaveBeenCalledTimes(1);
  expect(f.activate).toHaveBeenCalledTimes(1);
  expect(f.publish).toHaveBeenCalledTimes(1);
});

it("SC-oc22 does not reserve or install twice after losing the activation receipt", async () => {
  const f = provisionFixture();
  f.publish.mockRejectedValueOnce(new Error("reply lost"));
  await expect(f.restart()).rejects.toThrow("reply lost");
  await expect(f.restart()).resolves.toMatchObject({ userErrors: [] });
  expect(f.change).toHaveBeenCalledTimes(1);
  expect(f.activate).toHaveBeenCalledTimes(1);
  expect(f.call).toHaveBeenCalledTimes(1);
  expect(f.publish).toHaveBeenCalledTimes(2);
  expect(f.publish.mock.calls[0]).toEqual(f.publish.mock.calls[1]);
  // SC-q4ct The activation ABI stays contact-free even when publication is retried.
  const event = f.publish.mock.calls[0]![1] as {
    eventType: string;
    payload: Record<string, unknown>;
  };
  expect(event.eventType).toBe("organization.activated");
  expect(Object.keys(event.payload).sort()).toEqual([
    "activatedAt",
    "handle",
    "initialProfileCode",
    "organizationId",
    "ownerUserId",
  ]);
});

it("SC-oc22 SC-m0c1 restores the first organization after the IAM commit on another worker", async () => {
  const execution = { ...accountExecution(userId, randomUUID()), requestHash: "create-first" };
  const created: string[] = [];
  const confirmed: string[] = [];
  const runScript = jest.fn(async (script: unknown, params: { organizationId: string }) => {
    if (script === OrganizationCreateScript) {
      created.push(params.organizationId);
      return {
        organization: { id: params.organizationId, initialProfile: "free" },
        userErrors: [],
      };
    }
    expect(script).toBe(OrganizationFinishProvisioningScript);
    confirmed.push(params.organizationId);
    return { id: params.organizationId, name: firstOrganization.name, initialProfile: "free" };
  });
  const call = jest.fn(async (_action: string, params: { ownerId: string }) => ({
    assetGroup: { ownerType: "organization", ownerId: params.ownerId },
    userErrors: [],
  }));
  const runWorkflow = jest.fn(async (...args: unknown[]) =>
    args[0] === "events.emit" ? eventReply(...args) : initialPolicy(created[0]!),
  );
  const kernel = {
    workflow: { instanceId: execution.scope.instanceId },
    repository: {
      ...repository,
      txManager: { getConnection: () => ({ execute: async () => ({ rows: [{}] }) }) },
    },
    runScript,
    runWithWorkflowContext: (context: unknown, work: () => Promise<unknown>, admitted: unknown) => {
      expect(context).toEqual({ ...firstOrganization.context, userId });
      expect(admitted).toBe(execution);
      return work();
    },
  };
  const run = () =>
    new OrganizationCreateWorkflow({ call, runWorkflow } as never, kernel as never).run(
      firstOrganization,
      execution,
    );
  const lookup = jest
    .spyOn(repository.commandResults, "read")
    .mockRejectedValueOnce(new Error("worker stopped before provisioning"));
  try {
    await expect(run()).rejects.toThrow("worker stopped before provisioning");
    expect(created).toHaveLength(1);
    expect(call).not.toHaveBeenCalled();
    const [id] = created;
    expect(id).toBeTruthy();
    expect(id).not.toBe(userId);
    completed.clear();
    const result = await run();
    expect(result).toEqual({
      organization: { id, name: firstOrganization.name, initialProfile: "free" },
      userErrors: [],
    });
    completed.clear();
    await expect(run()).resolves.toEqual(result);
    expect(created).toEqual([id]);
    expect(confirmed).toEqual([id]);
    expect(runWorkflow.mock.calls.map(([name]) => name)).toEqual([
      "operations.applyEntitlements",
      "events.emit",
    ]);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("media.createAssetGroup", {
      ownerType: "organization",
      ownerId: id,
      provisionId: execution.commandId,
    });
  } finally {
    lookup.mockRestore();
  }
});

it("SC-cm04 schedules only failed or expired lifecycle publications with the original identity", async () => {
  const { recoverPublications } = await import("../services/lifecycle/schedule.js");
  const rows = ["ERROR", "PENDING", "CANCELLED", "expired"].map((commandId) => ({
    commandId,
    requestHash: "hash-" + commandId,
  }));
  const startWorkflow = jest.fn(async () => ({}));
  await recoverPublications({
    repository: { txManager: { getConnection: () => ({ execute: async () => ({ rows }) }) } },
    workflow: {
      retrieve: (id: string) => ({
        getStatus: async () => (id === "expired" ? null : { status: id }),
      }),
    },
    getServices: () => ({ broker: { startWorkflow } }),
  } as never);
  expect(startWorkflow).toHaveBeenCalledTimes(2);
  for (const original of [rows[0]!, rows[3]!]) {
    expect(startWorkflow).toHaveBeenCalledWith("iam.recoverLifecycle", original, {
      source: "content",
      operation: "recoverLifecycle",
      resourceId: original.commandId,
      content: original,
      onFailed: "restart",
    });
  }
});

it("SC-i4oc compensates an initial profile with no owner seat before activation", async () => {
  const f = provisionFixture();
  f.change.mockImplementationOnce(async (_kind, target) => {
    const { iam } = initialPolicy(target);
    return {
      iam: {
        ...iam,
        limits: {
          ...iam.limits,
          "iam.members": { kind: "GAUGE", unit: "count", mode: "HARD", value: 0 },
        },
      },
    };
  });
  await expect(f.restart()).resolves.toMatchObject({ userErrors: [{ code: "LIMIT_EXCEEDED" }] });
  await f.restart();
  expect(f.cancel).toHaveBeenCalledTimes(1);
  expect(f.activate).not.toHaveBeenCalled();
  expect(f.publish).not.toHaveBeenCalled();
});
