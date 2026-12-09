import {
  assertWorkflowAdmission,
  configureWorkflowExecution,
  signWorkflowAdmission,
} from "./admission.js";
import type { WorkflowModuleConfig } from "../core/types.js";

const secret = "test-admission-key-with-at-least-32-characters";
const params = { organizationId: "org-a", fileId: "file-a" };
const context = { authorization: { kind: "admin", subject: "user-a", organizationId: "org-a" } };
const config = {
  name: "worker",
  workflowApplications: { "media.import": "api" },
  workflowQueueApplications: { "media.import": { "media-imports": "worker" } },
  worker: true,
  apiServices: [],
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
    run(params, { authorization: { ...context.authorization, organizationId: "org-b" } }),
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
it("does not accept another execution version", () => {
  configureWorkflowExecution({ ...config, executionVersion: "v2" });
  expect(() => run()).toThrow("not accepted");
});

it("accepts direct execution and recovery only on the API owner", () => {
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

it("recovers a direct workflow only on the signed queue destination", () => {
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
