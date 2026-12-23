import {
  assertWorkflowAdmission,
  configureWorkflowExecution,
  signWorkflowAdmission,
} from "./admission.js";
import { assertWorkflowInputScope } from "../core/executionContext.js";
import type { WorkflowModuleConfig } from "../core/types.js";

const secret = "test-admission-key-with-at-least-32-characters";
const params = { organizationId: "org-a", fileId: "file-a" };
const context = {
  callerService: "media",
  scope: { kind: "organization", instanceId: "test", organizationId: "org-a" },
  authorization: {
    kind: "tenant",
    mode: "TENANT",
    subject: "user-a",
    organizationId: "org-a",
    sessionId: "session",
    admittedAt: 1000,
    grant: {
      id: "018f8f6d-7980-7000-9000-000000000001",
      scopes: ["openid"],
      expiresAt: 60000,
      expirySource: "grant",
    },
  },
};
const config = {
  name: "worker",
  workflowApplications: { "media.import": "api" },
  workflowQueueApplications: { "media.import": { "media-imports": "worker" } },
  worker: true,
  apiServices: [],
  instanceId: "test",
  executionVersion: "v1",
  admissionSecret: secret,
  listenQueues: ["media-imports"],
  declarations: [
    {
      service: "media",
      roles: ["api", "worker"],
      groups: ["imports"],
      queues: [],
      workflows: [
        {
          name: "media.import",
          className: "ImportWorkflow",
          group: "imports",
          execution: "queued",
          queue: "media-imports",
          policies: [],
        },
      ],
    },
  ],
} as unknown as WorkflowModuleConfig;
let route = { applicationName: "worker", queueName: "media-imports" } as {
  applicationName: string;
  queueName?: string;
};
function run(
  p = params,
  c = context,
  proof = signWorkflowAdmission(secret, "id-a", "media.import", "v1", [params, context], route),
) {
  return assertWorkflowAdmission("id-a", "ImportWorkflow", "ImportWorkflow", [p, c, proof]);
}
beforeEach(() => {
  route = { applicationName: "worker", queueName: "media-imports" };
  configureWorkflowExecution(config);
});
it("accepts a durable command on its assigned worker", () => expect(() => run()).not.toThrow());
it("rejects direct execution without API admission", () =>
  expect(() => run(params, context, "")).toThrow("not accepted"));
it("rejects tampered parameters and tenant identity", () => {
  expect(() => run({ ...params, fileId: "file-b" })).toThrow("not accepted");
  expect(() =>
    run(params, {
      ...context,
      authorization: { ...context.authorization, organizationId: "org-b" },
    }),
  ).toThrow("not accepted");
});
it("rejects API execution even with valid admission", () => {
  configureWorkflowExecution({ ...config, worker: false });
  expect(() => run()).toThrow("not assigned");
});
it("never executes another group when discovered or recovered", () => {
  configureWorkflowExecution({ ...config, listenQueues: ["media-maintenance"] });
  expect(() => run()).toThrow("not assigned");
});
it("SC-z1r5: an executor of another version leaves the job to a compatible one", () => {
  configureWorkflowExecution({ ...config, executionVersion: "v2" });
  expect(() => run()).toThrow("not accepted");
  configureWorkflowExecution(config);
  expect(() => run()).not.toThrow();
});
it("SC-z0r4 SC-l8v2: a worker of one group refuses jobs of another group, service or route", () => {
  const media = config.declarations[0]!;
  const job = (name: string, className: string, group: string, queue: string) => ({
    name,
    className,
    group,
    queue,
    execution: "queued" as const,
    policies: [],
  });
  configureWorkflowExecution({
    ...config,
    listenQueues: ["media-imports", "background_operations"],
    workflowQueueApplications: {
      "media.import": { "media-imports": "worker" },
      "media.index": { background_operations: "worker" },
      "media.cleanup": { "media-maintenance": "maintenance-worker" },
      "notifications.deliver": { background_operations: "notifications-worker" },
    },
    declarations: [
      {
        ...media,
        groups: ["imports", "maintenance"],
        workflows: [
          ...media.workflows,
          job("media.index", "IndexWorkflow", "imports", "background_operations"),
          job("media.cleanup", "CleanupWorkflow", "maintenance", "media-maintenance"),
        ],
      },
      {
        ...media,
        service: "notifications",
        workflows: [
          job("notifications.deliver", "DeliverWorkflow", "imports", "background_operations"),
        ],
      },
    ],
  } as WorkflowModuleConfig);
  const execute = (name: string, className: string, applicationName: string, queueName: string) => {
    const route = { applicationName, queueName };
    const proof = signWorkflowAdmission(secret, "id-a", name, "v1", [params, context], route);
    return assertWorkflowAdmission("id-a", className, className, [params, context, proof]);
  };
  expect(() => run()).not.toThrow();
  expect(() =>
    execute("media.index", "IndexWorkflow", "worker", "background_operations"),
  ).not.toThrow();
  // The second route of each job claims this worker, as after discovery in the shared database.
  for (const application of ["maintenance-worker", "worker"]) {
    expect(() =>
      execute("media.cleanup", "CleanupWorkflow", application, "media-maintenance"),
    ).toThrow("not assigned");
  }
  for (const application of ["notifications-worker", "worker"]) {
    expect(() =>
      execute("notifications.deliver", "DeliverWorkflow", application, "background_operations"),
    ).toThrow("not assigned");
  }
});
it("SC-b8d3: any replica of the assigned worker accepts a job and no other owner does", () => {
  for (const executorId of ["worker:a", "worker:b"]) {
    configureWorkflowExecution({ ...config, executorId });
    expect(() => run()).not.toThrow();
  }
  for (const core of [
    { name: "core-api", worker: false, apiServices: ["documents"], listenQueues: [] },
    { name: "core-worker" },
  ]) {
    configureWorkflowExecution({ ...config, ...core });
    expect(() => run()).toThrow("not assigned");
  }
});

it("SC-d7p5: accepts direct execution and recovery only on the API owner", () => {
  const direct = {
    ...config,
    name: "api",
    worker: false,
    apiServices: ["media"],
    listenQueues: [],
    declarations: [
      {
        ...config.declarations[0]!,
        workflows: [
          {
            name: "media.import",
            className: "ImportWorkflow",
            execution: "direct" as const,
            group: "api" as const,
            policies: [],
          },
        ],
      },
    ],
  };
  route = { applicationName: "api" };
  configureWorkflowExecution(direct);
  expect(() => run()).not.toThrow();
  expect(() => run(params, context, "")).toThrow("not accepted");
  configureWorkflowExecution({ ...direct, worker: true, apiServices: [] });
  expect(() => run()).toThrow("not assigned");
  configureWorkflowExecution({ ...direct, apiServices: ["documents"] });
  expect(() => run()).toThrow("not assigned");
});

it("SC-q7v4: recovers a direct workflow only on the signed queue destination", () => {
  const queuedDirect = {
    ...config,
    declarations: [
      {
        ...config.declarations[0]!,
        workflows: [
          {
            name: "media.import",
            className: "ImportWorkflow",
            execution: "direct" as const,
            group: "api" as const,
            policies: [],
          },
        ],
      },
    ],
  };
  configureWorkflowExecution(queuedDirect);
  expect(() => run()).not.toThrow();
  const proof = signWorkflowAdmission(
    secret,
    "id-a",
    "media.import",
    "v1",
    [params, context],
    route,
  );
  const tampered = JSON.parse(proof);
  tampered.route.queueName = "other";
  configureWorkflowExecution({
    ...queuedDirect,
    listenQueues: ["other"],
    workflowQueueApplications: { "media.import": { other: "worker" } },
  });
  expect(() => run(params, context, JSON.stringify(tampered))).toThrow("not accepted");
  configureWorkflowExecution({ ...queuedDirect, name: "other-worker" });
  expect(() => run(params, context, proof)).toThrow("not assigned");
  configureWorkflowExecution({
    ...queuedDirect,
    name: "api",
    worker: false,
    apiServices: ["media"],
  });
  expect(() => run(params, context, proof)).toThrow("not assigned");
});

it("SC-m0a3 binds deployment, caller, session and grant on the worker", () => {
  for (const tampered of [
    { ...context, callerService: "other" },
    { ...context, scope: { ...context.scope, instanceId: "other" } },
    { ...context, authorization: { ...context.authorization, sessionId: "other" } },
    {
      ...context,
      authorization: {
        ...context.authorization,
        grant: { ...context.authorization.grant, scopes: ["admin"] },
      },
    },
  ]) {
    expect(() => run(params, tampered)).toThrow("not accepted");
  }
  configureWorkflowExecution({ ...config, instanceId: "another-deployment" });
  expect(() => run()).toThrow("execution context");
});

it("SC-m0a2 refuses an operator or contradictory scope even with a valid route proof", () => {
  for (const invalid of [
    { ...context, authorization: { ...context.authorization, kind: "operator", mode: "OPERATOR" } },
    { ...context, authorization: { ...context.authorization, organizationId: "mismatch" } },
    { ...context, authorization: { ...context.authorization, admittedAt: 60001 } },
  ]) {
    const proof = signWorkflowAdmission(
      secret,
      "id-a",
      "media.import",
      "v1",
      [params, invalid],
      route,
    );
    expect(() => run(params, invalid, proof)).toThrow("execution context");
  }
});

it("SC-q7v2: event work names exactly the scope of its invocation", () => {
  const execution = {
    callerService: "events",
    scope: { kind: "organization" as const, instanceId: "test", organizationId: "org-a" },
  };
  const accept = (name: string, input: unknown) => () =>
    assertWorkflowInputScope(input, execution, {
      name,
      className: "EventWorkflow",
      group: "operations",
      execution: "queued",
      queue: "event_dispatch",
      policies: [],
      serviceAccess: { callers: ["events"], scope: "event" },
    });
  const own = { context: { organizationId: "org-a" } };
  const foreign = { context: { organizationId: "org-b" } };
  const pair = (scopeId: string) => ({ scopeType: "organization", scopeId });

  for (const name of ["events.dispatchPage", "events.settlePage"]) {
    expect(accept(name, { scope: pair("org-a") })).not.toThrow();
    expect(accept(name, { scope: pair("org-b") })).toThrow();
    expect(accept(name, { eventRefs: [own] })).toThrow();
    expect(accept(name, { scope: pair("org-a"), eventRefs: [own] })).toThrow();
  }
  expect(accept("events.deliver", { eventRefs: [own, own] })).not.toThrow();
  expect(accept("events.deliver", { eventRefs: [own, foreign] })).toThrow();
  expect(accept("events.deliver", { eventRefs: [] })).toThrow();
  expect(accept("events.deliver", { scope: pair("org-a"), eventRefs: [own] })).toThrow();
});
