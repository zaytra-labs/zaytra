import { jest } from "@jest/globals";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { WORKFLOW_EXECUTION_SCOPE, Workflow } from "./decorators.js";
import { configureWorkflowExecution, signWorkflowAdmission } from "./admission.js";
import type { WorkflowModuleConfig } from "../core/types.js";
import { WorkflowsConfigSchema } from "@zaytra/service-config";

jest.spyOn(DBOS, "workflow").mockReturnValue((_target, _key, descriptor) => descriptor);

const body = jest.fn(async () => "executed");
class RoutedWorkflow {
  name = "RoutedWorkflow";
  @Workflow("route")
  async run(..._args: unknown[]) {
    return body();
  }
}
const secret = "queue-admission-test-secret-at-least-32";
function configure(direct: boolean) {
  configureWorkflowExecution({
    name: "app",
    worker: true,
    apiServices: ["media"],
    listenQueues: ["queue", "other"],
    admissionSecret: secret,
    instanceId: "test",
    executionVersion: "v1",
    workflowApplications: { "media.route": "app" },
    workflowQueueApplications: { "media.route": { queue: "app", other: "app" } },
    declarations: [
      {
        service: "media",
        roles: [],
        groups: [],
        queues: [],
        workflows: [
          {
            name: "media.route",
            className: "RoutedWorkflow",
            execution: direct ? "direct" : "queued",
            ...(direct ? {} : { queue: "queue" }),
            policies: [],
            serviceAccess: { callers: ["media"], scope: "instance" },
          },
        ],
      },
    ],
  } as unknown as WorkflowModuleConfig);
}
beforeEach(() => {
  body.mockClear();
  jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("workflow");
});
afterEach(() => jest.restoreAllMocks());

it.each([
  [false, "queue", true],
  [false, "other", false],
  [false, undefined, false],
  [false, "_dbos_internal_queue", false],
  [true, undefined, true],
  [true, "_dbos_internal_queue", true],
  [true, "queue", false],
] as const)(
  "SC-qp10: direct=%s actual queue=%s admission allowed=%s",
  async (direct, actual, allowed) => {
    configure(direct);
    jest.spyOn(DBOS, "workflowQueueName", "get").mockReturnValue(actual);
    const route = { applicationName: "app", ...(direct ? {} : { queueName: "queue" }) };
    const args = [
      { value: 1 },
      { callerService: "media", scope: { kind: "instance", instanceId: "test" } },
    ];
    const proof = signWorkflowAdmission(secret, "workflow", "media.route", "v1", args, route);
    const result = new RoutedWorkflow().run(...args, proof);
    if (allowed) {
      await expect(result).resolves.toBe("executed");
      expect(body).toHaveBeenCalledTimes(1);
    } else {
      await expect(result).rejects.toThrow("does not match its signed admission route");
      expect(body).not.toHaveBeenCalled();
    }
  },
);

const base = {
  dbos_database_url: "postgres://unused",
  instance_id: "test",
  app_name: "app",
  execution_version: "v1",
  admission_secret: secret,
};
it("SC-qp06: Zaytra config applies defaults and preserves individual queue intervals", () => {
  expect(WorkflowsConfigSchema.parse(base)).toMatchObject({
    queue_polling_batch_size: 1000,
    queue_polling_coalesce_ms: 50,
  });
  expect(
    WorkflowsConfigSchema.parse({
      ...base,
      queue_polling_batch_size: 3,
      queue_polling_coalesce_ms: 1,
      queue_polling_interval_ms: { special: 30000 },
    }),
  ).toMatchObject({
    queue_polling_batch_size: 3,
    queue_polling_coalesce_ms: 1,
    queue_polling_interval_ms: { special: 30000 },
  });
});
it.each(["queue_polling_batch_size", "queue_polling_coalesce_ms"])(
  "SC-qp06: rejects invalid %s",
  (key) => {
    for (const value of [0, -1, 1.5, NaN, Infinity, -Infinity]) {
      expect(WorkflowsConfigSchema.safeParse({ ...base, [key]: value }).success).toBe(false);
    }
  },
);

it("runs the workflow body inside the instance execution scope with the workflow arguments", async () => {
  configure(true);
  jest.spyOn(DBOS, "workflowQueueName", "get").mockReturnValue(undefined);
  const seen: unknown[][] = [];
  let inside = false;
  const instance = Object.assign(new RoutedWorkflow(), {
    [WORKFLOW_EXECUTION_SCOPE](args: unknown[], work: () => Promise<unknown>) {
      seen.push(args);
      inside = true;
      return work().finally(() => {
        inside = false;
      });
    },
  });
  body.mockImplementationOnce(async () => (inside ? "scoped" : "unscoped"));
  const args = [
    { value: 1 },
    { callerService: "media", scope: { kind: "instance", instanceId: "test" } },
  ];
  const proof = signWorkflowAdmission(secret, "workflow", "media.route", "v1", args, {
    applicationName: "app",
  });
  await expect(instance.run(...args, proof)).resolves.toBe("scoped");
  expect(seen).toHaveLength(1);
  expect(seen[0]![0]).toEqual({ value: 1 });
});

it("SC-m0a3: compensation re-enters the verified execution scope on failure", async () => {
  configure(true);
  jest.spyOn(DBOS, "workflowQueueName", "get").mockReturnValue(undefined);
  const seen: unknown[] = [];
  const instance = Object.assign(new RoutedWorkflow(), {
    [WORKFLOW_EXECUTION_SCOPE](args: unknown[], work: () => Promise<unknown>) {
      seen.push(args[1]);
      return work();
    },
  });
  const execution = { callerService: "media", scope: { kind: "instance", instanceId: "test" } };
  const args = [{ value: 1 }, execution];
  const proof = signWorkflowAdmission(secret, "workflow", "media.route", "v1", args, {
    applicationName: "app",
  });
  body.mockRejectedValueOnce(new Error("after admission"));
  await expect(instance.run(...args, proof)).rejects.toThrow("after admission");
  expect(seen).toEqual([execution, execution]);
  expect(seen[1]).toBe(seen[0]);
  expect(seen[0]).not.toBe(execution);
});
