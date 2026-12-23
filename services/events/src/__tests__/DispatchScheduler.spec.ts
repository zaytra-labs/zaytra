import { afterEach, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { DispatchHealthSnapshot } from "../repositories/Repository.js";

const serviceConfig = await import("@zaytra/service-config");
jest.unstable_mockModule("@zaytra/service-config", () => ({
  ...serviceConfig,
  serviceHasRole: () => true,
}));

let DispatchScheduler: typeof import("../DispatchScheduler.js").DispatchScheduler;
let Kernel: typeof import("../kernel/Kernel.js").Kernel;

beforeAll(async () => {
  ({ DispatchScheduler } = await import("../DispatchScheduler.js"));
  ({ Kernel } = await import("../kernel/Kernel.js"));
});

afterEach(() => jest.restoreAllMocks());

function health(outcomeUnknownDeadLetters: number): DispatchHealthSnapshot {
  return {
    oldestUnfinishedSeconds: 0,
    staleClaimed: 0,
    staleDispatching: 0,
    scopesWithFullWindow: 0,
    auditFailed: 0,
    auditOldestPendingSeconds: 0,
    outcomeUnknownDeadLetters,
  };
}

describe("DispatchScheduler health snapshot", () => {
  it("SC-z4d3: takes the first snapshot at startup", () => {
    const readDispatchHealth = jest.fn(async () => health(0));
    jest.spyOn(Kernel, "isInitialized").mockReturnValue(true);
    jest
      .spyOn(Kernel, "getInstance")
      .mockReturnValue({ repository: { readDispatchHealth } } as unknown as InstanceType<
        typeof Kernel
      >);

    new DispatchScheduler({} as ServiceBroker).onModuleInit();

    expect(readDispatchHealth).toHaveBeenCalledTimes(1);
  });

  it("SC-z4d2: logs an error only when outcome-unknown dead letters grow", async () => {
    const counts = [0, 1, 1, 3, 2, 2];
    const readDispatchHealth = jest.fn(async () => health(counts.shift() ?? 0));
    jest.spyOn(Kernel, "isInitialized").mockReturnValue(true);
    jest
      .spyOn(Kernel, "getInstance")
      .mockReturnValue({ repository: { readDispatchHealth } } as unknown as InstanceType<
        typeof Kernel
      >);
    const scheduler = new DispatchScheduler({} as ServiceBroker);
    const logger = (scheduler as unknown as { logger: { error: (...args: unknown[]) => void } })
      .logger;
    const error = jest.spyOn(logger, "error").mockImplementation(() => undefined);

    for (let tick = 0; tick < 6; tick++) {
      await scheduler.collectHealth();
    }

    expect(readDispatchHealth).toHaveBeenCalledTimes(6);
    expect(error.mock.calls.map(([fields]) => fields)).toEqual([
      { outcomeUnknownDeadLetters: 1, added: 1 },
      { outcomeUnknownDeadLetters: 3, added: 2 },
    ]);
  });
});
