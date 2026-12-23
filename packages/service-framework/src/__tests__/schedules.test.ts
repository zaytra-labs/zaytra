import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { beginRuntimeShutdown } from "@zaytra/service-config";
import { ServiceSchedule } from "../bases.js";
import { defineService } from "../definition.js";
import { ServiceHost } from "../runtime.js";
import { Cron, Interval, startServiceSchedules } from "../schedules.js";
import { emptyDeclaration, fakeBroker, testConfig } from "./helpers.js";

const host = (roles: ("api" | "scheduler")[]) =>
  new ServiceHost(defineService({ name: "demo", options: {} }), {
    broker: fakeBroker("demo"),
    config: testConfig(),
    roles,
    declaration: emptyDeclaration("demo"),
  });
afterEach(() => {
  jest.useRealTimers();
});

describe("service schedules", () => {
  it("does not tick on retained executors or after runtime shutdown begins", async () => {
    jest.useFakeTimers();
    const previous = process.env.ZAYTRA_RETAINED_EXECUTOR;
    let calls = 0;
    class Tick extends ServiceSchedule {
      @Interval(10) async run() {
        calls++;
      }
    }
    const schedule = startServiceSchedules(host(["scheduler"]), [Tick]);
    try {
      process.env.ZAYTRA_RETAINED_EXECUTOR = "true";
      await jest.advanceTimersByTimeAsync(20);
      expect(calls).toBe(0);
      delete process.env.ZAYTRA_RETAINED_EXECUTOR;
      beginRuntimeShutdown();
      await jest.advanceTimersByTimeAsync(20);
      expect(calls).toBe(0);
    } finally {
      await schedule.close();
      if (previous === undefined) {
        delete process.env.ZAYTRA_RETAINED_EXECUTOR;
      } else {
        process.env.ZAYTRA_RETAINED_EXECUTOR = previous;
      }
    }
  });
  it("checks eligibility on each tick, blocks reentry and waits for active work on close", async () => {
    jest.useFakeTimers();
    let allowed = true;
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    class Tick extends ServiceSchedule {
      @Interval(10)
      async run() {
        expect(this.ctx.kind).toBe("schedule");
        calls++;
        await gate;
      }
    }
    const runtime = host(["scheduler"]);
    const schedule = startServiceSchedules(runtime, [Tick], () => allowed);
    await jest.advanceTimersByTimeAsync(30);
    expect(calls).toBe(1);
    release();
    await jest.advanceTimersByTimeAsync(10);
    expect(calls).toBe(2);
    allowed = false;
    await jest.advanceTimersByTimeAsync(30);
    expect(calls).toBe(2);
    await schedule.close();
    allowed = true;
    await jest.advanceTimersByTimeAsync(20);
    expect(calls).toBe(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("SC-s7k1 SC-y5r1: allows explicit reentry and does not register schedules in an API-only runtime", async () => {
    jest.useFakeTimers();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    class Tick extends ServiceSchedule {
      @Interval(10, { reentrant: true })
      async run() {
        calls++;
        await gate;
      }
    }
    const api = startServiceSchedules(host(["api"]), [Tick], () => true);
    await jest.advanceTimersByTimeAsync(20);
    expect(calls).toBe(0);
    const scheduler = startServiceSchedules(host(["scheduler"]), [Tick], () => true);
    await jest.advanceTimersByTimeAsync(30);
    expect(calls).toBe(3);
    release();
    await scheduler.close();
    await api.close();
  });

  it("executes cron expressions and removes timers on shutdown", async () => {
    jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    let calls = 0;
    class Tick extends ServiceSchedule {
      @Cron("* * * * * *", { timeZone: "UTC" }) async run() {
        calls++;
      }
    }
    const schedule = startServiceSchedules(host(["scheduler"]), [Tick], () => true);
    await jest.advanceTimersByTimeAsync(2100);
    expect(calls).toBe(2);
    await schedule.close();
    expect(jest.getTimerCount()).toBe(0);
  });
});
