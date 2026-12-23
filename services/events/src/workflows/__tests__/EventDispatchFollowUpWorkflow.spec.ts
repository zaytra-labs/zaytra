import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as runtime from "@zaytra/service-runtime";

const calls: string[] = [];
const dbos = {
  workflowID: "",
  getWorkflowStatus: jest.fn<(id: string) => Promise<{ status: string } | null>>(),
  getResult: jest.fn<(id: string, seconds: number) => Promise<unknown>>(),
  sleep: jest.fn(async () => {}),
};
const executeScript = jest.fn<(script: unknown, input: unknown) => Promise<unknown>>();
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  DBOS: dbos,
  BrokerWorkflows: class {
    readonly logger = { warn: () => {}, error: () => {} };
    constructor(readonly broker: unknown) {}
  },
  Workflow: () => () => {},
  WorkflowStep: () => () => {},
  createTransactionalStep: () => () => {},
}));
jest.unstable_mockModule("../../kernel/Kernel.js", () => ({
  Kernel: { getInstance: () => ({ executeScript }) },
}));
const { EventDispatchFollowUpWorkflow } = await import("../EventDispatchFollowUpWorkflow.js");
const { EventDispatchWorkflow } = await import("../EventDispatchWorkflow.js");
const { dispatchCoordinatorDeduplicationId, nextDispatchCoordinatorId } =
  await import("../EventDispatchPolicy.js");

const scope = { scopeType: "organization" as const, scopeId: "organization-1" };
const coordinatorId = "events:dispatch:organization:organization-1:emit:event";
const startWorkflow = jest.fn(
  async (
    _name: string,
    _input: unknown,
    _idempotency: unknown,
    options: { workflowId: string; enqueueOptions?: unknown },
  ) => ({ workflowId: options.workflowId, status: "started" as const }),
);
const broker = { startWorkflow } as never;

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  dbos.workflowID = `${coordinatorId}:follow-up`;
  dbos.getWorkflowStatus.mockReset().mockResolvedValue({ status: "SUCCESS" });
  dbos.getResult.mockReset().mockResolvedValue(null);
  executeScript.mockReset().mockImplementation(async () => {
    calls.push("read log");
    return true;
  });
});

describe("EventDispatchFollowUpWorkflow", () => {
  const followUp = () => new EventDispatchFollowUpWorkflow(broker).run({ scope, coordinatorId });

  it("SC-g4p1 SC-g4p3: reads the log only after the coordinator ended and starts the next one", async () => {
    const statuses = ["PENDING", "ENQUEUED", "SUCCESS"];
    dbos.getWorkflowStatus.mockImplementation(async () => {
      const status = statuses.shift()!;
      calls.push(status);
      return { status };
    });

    const next = nextDispatchCoordinatorId(scope, coordinatorId);
    await expect(followUp()).resolves.toEqual({ nextCoordinatorId: next });

    expect(calls).toEqual(["PENDING", "ENQUEUED", "SUCCESS", "read log"]);
    expect(startWorkflow).toHaveBeenCalledTimes(1);
    const [name, input, , options] = startWorkflow.mock.calls[0]!;
    expect([name, input]).toEqual(["events.dispatch", { scope }]);
    expect(options).toMatchObject({
      workflowId: next,
      duplicationPolicy: "return-existing",
      enqueueOptions: { deduplicationID: dispatchCoordinatorDeduplicationId(scope) },
    });
  });

  it("SC-g4p4: starts nothing when the scope has nothing to claim", async () => {
    executeScript.mockResolvedValue(false);
    await expect(followUp()).resolves.toEqual({ nextCoordinatorId: null });
    expect(startWorkflow).not.toHaveBeenCalled();
  });

  it("SC-g4p5: a repeated run asks for the same next coordinator", async () => {
    startWorkflow.mockRejectedValueOnce(new Error("acknowledgement lost"));
    await followUp();
    await followUp();
    const ids = startWorkflow.mock.calls.map(([, , , options]) => options.workflowId);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
  });

  it.each([null, { status: "ERROR" }, { status: "CANCELLED" }])(
    "treats a coordinator with the status %j as ended",
    async (status) => {
      dbos.getWorkflowStatus.mockResolvedValue(status);
      await followUp();
      expect(dbos.getResult).not.toHaveBeenCalled();
      expect(executeScript).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the length of the next ID when coordinators follow each other", () => {
    let id = coordinatorId;
    for (let run = 0; run < 100; run++) {
      id = nextDispatchCoordinatorId(scope, id);
    }
    expect(id).toHaveLength(nextDispatchCoordinatorId(scope, coordinatorId).length);
  });
});

describe("EventDispatchWorkflow follow-up", () => {
  const coordinate = () => new EventDispatchWorkflow(broker).run({ scope });
  const started = () =>
    startWorkflow.mock.calls.map(([name, , , { workflowId }]) => [name, workflowId]);

  beforeEach(() => {
    dbos.workflowID = coordinatorId;
  });

  it.each(["empty", "windowFull"] as const)(
    "SC-g4p1 SC-g4p3: starts the follow-up as the last step after the page result %s",
    async (kind) => {
      dbos.getResult.mockResolvedValue({ kind });
      await expect(coordinate()).resolves.toEqual({ pages: 1, claimed: 0, stop: kind });
      expect(started()).toEqual([
        ["events.dispatchPage", `${coordinatorId}:page:1`],
        ["events.dispatchFollowUp", `${coordinatorId}:follow-up`],
      ]);
      expect(startWorkflow.mock.calls[1]![1]).toEqual({ scope, coordinatorId });
    },
  );

  it("SC-t2ed: leaves a coordinator that failed to the scheduler", async () => {
    dbos.getResult.mockResolvedValue({ kind: "blocked", ownerPageId: "owner" });
    dbos.getWorkflowStatus.mockResolvedValue({ status: "ERROR" });
    await expect(coordinate()).rejects.toMatchObject({ code: "EVENT_DISPATCH_PAGE_FAILED" });
    expect(started()).toEqual([["events.dispatchPage", `${coordinatorId}:page:1`]]);
  });
});
