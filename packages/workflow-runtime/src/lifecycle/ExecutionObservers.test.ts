import { describe, expect, it, jest } from "@jest/globals";
import {
  ExecutionObservers,
  settleObserver,
  type ExecutionCompleted,
} from "./ExecutionObservers.js";

const metadata = { boundary: "kernel" as const, operation: "fixture.read" };
describe("ExecutionObservers", () => {
  it("preserves results and original exceptions with an empty observer set", async () => {
    const observers = new ExecutionObservers();
    const value = { result: 42 };
    const error = new Error("original");
    expect(await observers.run(metadata, async () => value)).toBe(value);
    await expect(
      observers.run(metadata, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });

  it("isolates throwing, rejecting, and stalled observers and reports once", async () => {
    const events: ExecutionCompleted[] = [];
    const original = new Error("secret message");
    const report = jest.fn<(error: unknown, event: Readonly<ExecutionCompleted>) => void>();
    const observer = {
      onComplete: (event: ExecutionCompleted) => {
        events.push(event);
      },
    };
    const observers = new ExecutionObservers({
      observers: [
        {
          onStart: () => {
            throw new Error("observer");
          },
          onComplete: async () => {
            throw new Error("observer");
          },
        },
        { onStart: () => new Promise<void>(() => {}) },
        observer,
        observer,
      ],
      reportError: report,
    });
    await expect(
      observers.run(metadata, async () => {
        throw original;
      }),
    ).rejects.toBe(original);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ operation: "fixture.read", outcome: "error" });
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(Object.isFrozen(events[0])).toBe(true);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(original, events[0]);
  });

  it("completes a handle only once and snapshots the registration list", () => {
    const complete = jest.fn<(event: Readonly<ExecutionCompleted>) => void>();
    const list = [{ onComplete: complete }];
    const observers = new ExecutionObservers({ observers: list });
    list.length = 0;
    const finish = observers.begin(metadata);
    finish("success");
    finish("error");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("bounds lifecycle waits and clears timers", async () => {
    jest.useFakeTimers();
    try {
      const work = settleObserver(() => new Promise<void>(() => {}), 10);
      await jest.advanceTimersByTimeAsync(10);
      await work;
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
