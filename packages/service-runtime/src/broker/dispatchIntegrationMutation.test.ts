import { beforeEach, expect, it, jest } from "@jest/globals";
import type { WorkflowExecutionContext } from "@zaytra/workflow-runtime";
import type { ServiceBroker } from "./ServiceBroker.js";

const sleep = jest.fn(async (_delay: number) => {});
const build = jest.fn((_operation: string, _identity: unknown) => "original-child");
jest.unstable_mockModule("@zaytra/workflow-runtime", () => ({
  DBOS: { workflowID: "dispatcher", sleep },
  buildIdempotencyKey: build,
  isTransientOperationFailure: (error: { code?: string }) => error.code === "ECONNRESET",
  toOperationError: (error: unknown) => error,
  retryCheckpointedOperation: <T>(call: () => Promise<T>) => call(),
}));
const { dispatchIntegrationMutation } = await import("./dispatchIntegrationMutation.js");
const context: WorkflowExecutionContext = {
  callerService: "iam",
  commandId: "dispatcher",
  requestHash: "digest",
  scope: { kind: "instance", instanceId: "unit" },
};
const identity = { source: "client", apiKeyId: "lifecycle", clientKey: "key" } as const;
const permit = { dispatcher: "dispatcher", requestHash: "digest", workflowId: "original-child" };

function harness() {
  const admission = {
    rejectBeforeEnqueue: jest.fn(async (_permit: typeof permit) => true),
    claim: jest.fn(async () => "claimed"),
    finish: jest.fn(async (_permit: typeof permit) => {}),
  };
  const broker = {
    serviceName: "iam",
    getWorkflowRegistry: () => ({ integrationAdmission: admission }),
    startWorkflow: jest.fn(async () => ({ workflowId: "original-child", status: "started" })),
    getWorkflowStatus: jest.fn<() => Promise<{ status: string } | null>>(async () => ({
      status: "SUCCESS",
    })),
    getWorkflowResult: jest.fn(async () => ({ pending: false, result: "receipt" })),
  };
  return {
    admission,
    broker,
    run: (ctx = context) =>
      dispatchIntegrationMutation(
        broker as unknown as ServiceBroker,
        ctx,
        "iam.tenantLifecycle",
        { change: "setHold" },
        identity,
        "org:organization:org",
      ),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});
it("SC-b4re backs off before admission, joins a lost reply and releases once after termination", async () => {
  const { admission, broker, run } = harness();
  admission.claim.mockResolvedValueOnce("wait");
  broker.startWorkflow.mockRejectedValueOnce({ outcome: "unknown", code: "ETIMEDOUT" });
  broker.getWorkflowStatus
    .mockResolvedValueOnce({ status: "ENQUEUED" })
    .mockResolvedValueOnce({ status: "PENDING" });
  expect(await run()).toBe("receipt");
  expect(build).toHaveBeenCalledWith("iam.tenantLifecycle", {
    ...identity,
    callerService: "iam",
    instanceId: "unit",
  });
  expect(broker.startWorkflow).toHaveBeenCalledTimes(1);
  expect(admission.claim).toHaveBeenCalledTimes(2);
  expect(admission.finish).toHaveBeenCalledTimes(1);
  expect(admission.finish).toHaveBeenCalledWith(permit);
  expect(sleep).toHaveBeenCalledTimes(2);
  expect(admission.finish.mock.invocationCallOrder[0]).toBeGreaterThan(
    broker.getWorkflowStatus.mock.invocationCallOrder[2]!,
  );
});
it("SC-b4re retries an interrupted start with identical input and never enqueues after settlement", async () => {
  const { admission, broker, run } = harness();
  broker.startWorkflow.mockRejectedValueOnce({ code: "ECONNRESET" });
  broker.getWorkflowStatus.mockResolvedValueOnce(null);
  expect(await run()).toBe("receipt");
  expect(broker.startWorkflow).toHaveBeenCalledTimes(2);
  expect(broker.startWorkflow.mock.calls[0]).toEqual(broker.startWorkflow.mock.calls[1]);
  admission.claim.mockResolvedValueOnce("finished");
  expect(await run()).toBe("receipt");
  expect(broker.startWorkflow).toHaveBeenCalledTimes(2);
});
it("SC-b4re rejects unauthorized dispatch before claim and settles definitive rejections", async () => {
  const { admission, broker, run } = harness();
  await expect(run({ ...context, callerService: "other" })).rejects.toThrow("FORBIDDEN");
  expect(admission.claim).not.toHaveBeenCalled();
  broker.startWorkflow.mockRejectedValueOnce({ errors: [{ code: "FORBIDDEN" }] });
  broker.getWorkflowStatus.mockResolvedValueOnce(null);
  await expect(run()).rejects.toMatchObject({ errors: [{ code: "FORBIDDEN" }] });
  expect(admission.rejectBeforeEnqueue).toHaveBeenCalledWith(permit);
});

it("SC-b4re settles an unrecognized permanent start failure exactly once", async () => {
  const { admission, broker, run } = harness();
  const failure = new Error("Missing execution application");
  broker.startWorkflow.mockRejectedValueOnce(failure);
  await expect(run()).rejects.toBe(failure);
  expect(admission.rejectBeforeEnqueue).toHaveBeenCalledWith(permit);
  expect(broker.startWorkflow).toHaveBeenCalledTimes(1);
});

it("SC-b4re returns a terminal child error without rereading it", async () => {
  const { broker, run } = harness();
  broker.getWorkflowStatus.mockResolvedValueOnce({ status: "ERROR" });
  broker.getWorkflowResult.mockRejectedValueOnce({ message: "Failed", retryable: true });
  await expect(run()).rejects.toMatchObject({ message: "Failed" });
  expect(broker.getWorkflowResult).toHaveBeenCalledTimes(1);
});
