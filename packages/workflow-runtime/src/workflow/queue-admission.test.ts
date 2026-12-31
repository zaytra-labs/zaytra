import { jest } from "@jest/globals";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { WORKFLOW_EXECUTION_SCOPE, Workflow } from "./decorators.js";
import { configureWorkflowExecution, signWorkflowAdmission } from "./admission.js";
import type { WorkflowModuleConfig } from "../core/types.js";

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
    jest
      .spyOn(DBOS, "getWorkflowStatus")
      .mockResolvedValue({ queueName: actual } as NonNullable<
        Awaited<ReturnType<typeof DBOS.getWorkflowStatus>>
      >);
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

it("runs the workflow body inside the instance execution scope with the workflow arguments", async () => {
  configure(true);
  jest
    .spyOn(DBOS, "getWorkflowStatus")
    .mockResolvedValue({ queueName: undefined } as NonNullable<
      Awaited<ReturnType<typeof DBOS.getWorkflowStatus>>
    >);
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
  jest
    .spyOn(DBOS, "getWorkflowStatus")
    .mockResolvedValue({ queueName: undefined } as NonNullable<
      Awaited<ReturnType<typeof DBOS.getWorkflowStatus>>
    >);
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
