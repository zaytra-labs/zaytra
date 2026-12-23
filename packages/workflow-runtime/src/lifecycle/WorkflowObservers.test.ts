import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { DBOS } from "@dbos-inc/dbos-sdk";
import type { DrizzleDataSource } from "@dbos-inc/drizzle-datasource";
import { attachWorkflowObservers, runObservedWorkflow } from "./WorkflowObservers.js";
import type { ExecutionCompleted } from "./ExecutionObservers.js";
import { runTransactionalStep } from "../transaction/runTransactionalStep.js";
import { runStep } from "../step/runStep.js";

let detach = () => {};
afterEach(() => {
  detach();
  jest.restoreAllMocks();
});
describe("workflow extension boundaries", () => {
  function observe() {
    const events: ExecutionCompleted[] = [];
    detach = attachWorkflowObservers({
      observers: [
        {
          onComplete(event) {
            events.push(event);
          },
        },
        {
          async onComplete() {
            throw new Error("observer failure");
          },
        },
      ],
    });
    return events;
  }
  it("observes step retry attempts and only one durable completion", async () => {
    const events = observe();
    jest.spyOn(DBOS, "runStep").mockImplementation(async (callback) => {
      try {
        return await callback();
      } catch {
        return callback();
      }
    });
    let calls = 0;
    const result = await runStep(
      async () => {
        if (++calls === 1) {
          throw Object.assign(new Error("retry"), { retryable: true });
        }
        return 42;
      },
      { methodName: "read", retry: { maxAttempts: 2, intervalSeconds: 0, backoffRate: 1 } },
      { workflowId: "execution" },
    );
    expect(result).toBe(42);
    expect(events.map((e) => [e.phase, e.attempt, e.outcome])).toEqual([
      ["attempt", 1, "error"],
      ["attempt", 2, "success"],
      ["durable", undefined, "success"],
    ]);
  });
  it("SC-f62b SC-d7p5: does not execute a cached step or count it as a new commit", async () => {
    const events = observe();
    jest.spyOn(DBOS, "runStep").mockImplementation(async () => ({ kind: "ok", data: 42 }) as never);
    const callback = jest.fn(async () => 7);
    expect(await runStep(callback, { methodName: "read" }, { workflowId: "execution" })).toBe(42);
    expect(callback).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ disposition: "replayed", phase: "durable" });
  });
  it("distinguishes transactional attempts, commit, and replay", async () => {
    const events = observe();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("execution");
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(true);
    let replay = false;
    const fn = jest.fn(async () => 42);
    const database = {};
    const dataSource = {
      get client() {
        return database;
      },
      async runTransaction<T>(body: () => Promise<T>) {
        return replay ? (42 as T) : body();
      },
    } as unknown as DrizzleDataSource<object>;
    const options = {
      methodName: "write",
      txManager: () => ({
        async runWithExistingTransaction<T>(_tx: object, body: () => Promise<T>) {
          return body();
        },
      }),
      dataSource: () => dataSource,
    };
    await runTransactionalStep(fn, options);
    replay = true;
    await runTransactionalStep(fn, options);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(events.map((e) => [e.phase, e.disposition])).toEqual([
      ["attempt", undefined],
      ["durable", "committed"],
      ["durable", "replayed"],
    ]);
  });
  it("does not mistake pre-callback infrastructure failure for replay", async () => {
    const events = observe();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("execution");
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(true);
    const error = new Error("connection");
    const dataSource = {
      get client() {
        return {};
      },
      async runTransaction() {
        throw error;
      },
    } as unknown as DrizzleDataSource<object>;
    await expect(
      runTransactionalStep(async () => 42, {
        methodName: "write",
        txManager: () => ({
          async runWithExistingTransaction<T>(_tx: object, body: () => Promise<T>) {
            return body();
          },
        }),
        dataSource: () => dataSource,
      }),
    ).rejects.toBe(error);
    expect(events[0]).toMatchObject({ outcome: "error", disposition: "unknown" });
  });
  it("marks workflow body completion separately and detaches observers", async () => {
    const events = observe();
    await runObservedWorkflow("fixture.workflow", async () => 42);
    detach();
    await runObservedWorkflow("fixture.workflow", async () => 42);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ boundary: "workflow", phase: "body" });
    expect(events[0]?.disposition).toBeUndefined();
  });
});
