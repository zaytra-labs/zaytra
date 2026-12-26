import { CacheSession } from "@zaytra/cache";
import { WORKFLOW_EXECUTION_SCOPE, type WorkflowExecutionContext } from "@zaytra/workflow-runtime";
import type { WorkflowDeclaration } from "@zaytra/service-config";
import { BrokerWorkflows } from "../BrokerWorkflows.js";
import type { ServiceBroker } from "../ServiceBroker.js";
import { bindWorkflowExecution } from "../WorkflowAuthorization.js";

const declaration = {
  name: "iam.userUpdateProfile",
  className: "UserUpdateProfileWorkflow",
  group: "mutations",
  execution: "queued",
  queue: "aggregate_mutations",
  authorization: "account",
  policies: [],
} as const satisfies WorkflowDeclaration;

const adminContext = {
  user: { id: "user" },
  organizationId: "selected",
  project: { id: "project", organizationId: "selected" },
  permissions: [],
  isOrganizationOwner: false,
  sessionId: "session",
  grant: {
    id: "018f8f6d-7980-7000-9000-000000000001",
    scopes: ["openid"],
    expiresAt: 4_102_444_800_000,
    expirySource: "token" as const,
    refreshToken: "private-refresh",
  },
  accessToken: "private-bearer",
};

class NestProbe extends BrokerWorkflows {
  async run() {
    return { execution: this.workflowExecution, cache: CacheSession.current()?.context };
  }
  async compensate() {
    return this.run();
  }
}

it("SC-m0u1 binds account work before and after a tenant selection without persisting credentials", () => {
  for (const claims of [adminContext, { ...adminContext, organizationId: null, project: null }]) {
    const execution = bindWorkflowExecution("alpha", "iam", declaration, { adminContext: claims });
    expect(execution.scope).toEqual({ kind: "instance", instanceId: "alpha" });
    expect(execution.authorization).toMatchObject({
      kind: "account",
      mode: "TENANT",
      subject: "user",
      sessionId: "session",
      admittedAt: expect.any(Number),
      grant: {
        id: claims.grant.id,
        scopes: ["openid"],
        expiresAt: claims.grant.expiresAt,
        expirySource: "token",
      },
    });
    expect(JSON.stringify(execution)).not.toMatch(/private-|permissions|organizationId|projectId/);
    expect(Object.isFrozen(execution.authorization?.grant.scopes)).toBe(true);
  }
  expect(() => bindWorkflowExecution("alpha", "iam", declaration)).toThrow(
    "Access denied: workflow:run: Verified workflow authorization is required",
  );
  expect(() =>
    bindWorkflowExecution("alpha", "iam", declaration, {
      adminContext: {
        ...adminContext,
        project: { ...adminContext.project, organizationId: "other" },
      },
    }),
  ).toThrow();
});

it("SC-m0d1 restores an isolated Nest context for execution and compensation", async () => {
  const broker = {
    serviceName: "iam",
    getWorkflowRegistry: () => ({}),
  } as unknown as ServiceBroker;
  const host = new NestProbe(broker);
  const execution = bindWorkflowExecution("alpha", "iam", declaration, { adminContext });
  const outer = new CacheSession({
    organizationId: "selected",
    projectId: "project",
    user: "other",
  });
  await CacheSession.run(async () => {
    for (const phase of ["run", "compensate"] as const) {
      const result = await host[WORKFLOW_EXECUTION_SCOPE]([{}, execution], async () => {
        expect(BrokerWorkflows.executionFor(broker)).toBe(execution);
        expect(BrokerWorkflows.executionFor({} as ServiceBroker)).toBeUndefined();
        return host[phase]();
      });
      expect(result).toEqual({ execution, cache: { instanceId: "alpha", user: "user" } });
      expect(BrokerWorkflows.executionFor(broker)).toBeUndefined();
      expect(CacheSession.current()).toBe(outer);
    }
  }, outer);
});

it("SC-m0a3 preserves admission on a child, omitting the parent's command identity", () => {
  const parent: WorkflowExecutionContext = {
    ...bindWorkflowExecution("alpha", "iam", declaration, { adminContext }),
    commandId: "command",
    requestHash: "digest",
  };
  const child = bindWorkflowExecution("alpha", "child-owner", declaration, {
    workflowContext: parent,
  });
  expect(child).toEqual({
    callerService: "child-owner",
    scope: parent.scope,
    authorization: parent.authorization,
  });
  expect(() =>
    bindWorkflowExecution("beta", "child-owner", declaration, { workflowContext: parent }),
  ).toThrow();
  expect(() =>
    bindWorkflowExecution("alpha", "child-owner", declaration, {
      workflowContext: parent,
      adminContext,
    }),
  ).toThrow();
});

it("SC-op66 binds only IAM operator work to the original instance and role epoch", () => {
  const operation = {
    ...declaration,
    name: "iam.operatorCommand",
    authorization: "operator",
  } as const;
  const workflowContext = {
    callerService: "iam",
    scope: { kind: "instance", instanceId: "alpha" },
    authorization: {
      kind: "operator",
      mode: "OPERATOR",
      subject: "user",
      sessionId: "session",
      admittedAt: Date.now(),
      roleEpoch: 5,
      grant: adminContext.grant,
    },
  } as const;
  const bind = (context: WorkflowExecutionContext, service = "iam") =>
    bindWorkflowExecution("alpha", service, operation, { workflowContext: context });
  const execution = bind(workflowContext);
  expect(execution.authorization).toMatchObject({
    kind: "operator",
    roleEpoch: 5,
    grant: { id: adminContext.grant.id },
  });
  expect(JSON.stringify(execution)).not.toContain("private-refresh");
  expect(() => bind(workflowContext, "apps")).toThrow();
  expect(() => bind({ ...workflowContext, callerService: "apps" })).toThrow();
  expect(() =>
    bind({ ...workflowContext, scope: { kind: "instance", instanceId: "other" } }),
  ).toThrow();
  expect(() =>
    bind({ ...workflowContext, authorization: { ...workflowContext.authorization, roleEpoch: 0 } }),
  ).toThrow();
  expect(() => bindWorkflowExecution("alpha", "iam", operation, { adminContext })).toThrow();
  expect(() => bindWorkflowExecution("alpha", "iam", declaration, { workflowContext })).toThrow();
});

it("SC-9d28 recovers the stored tenant scope without the original request", async () => {
  const broker = {
    serviceName: "iam",
    getWorkflowRegistry: () => ({}),
  } as unknown as ServiceBroker;
  const admitted = bindWorkflowExecution(
    "alpha",
    "iam",
    { ...declaration, authorization: "tenant" },
    { adminContext },
  );
  // Recovery reads the arguments from the workflow history.
  const stored = JSON.parse(JSON.stringify(admitted)) as WorkflowExecutionContext;
  const host = new NestProbe(broker, "recovered");
  const recovered = () => host[WORKFLOW_EXECUTION_SCOPE]([{}, stored], () => host.run());
  const own = {
    instanceId: "alpha",
    organizationId: "selected",
    projectId: "project",
    user: "user",
  };

  expect(CacheSession.current()).toBeUndefined();
  expect((await recovered()).cache).toEqual(own);
  // Work of another tenant around the recovery does not leak into it.
  const other = new CacheSession({ organizationId: "other", projectId: "foreign", user: "other" });
  expect((await CacheSession.run(recovered, other)).cache).toEqual(own);
});
