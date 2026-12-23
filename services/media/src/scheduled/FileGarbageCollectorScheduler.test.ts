import { expect, jest, test } from "@jest/globals";

const isInitialized = jest.fn<() => boolean>();
jest.unstable_mockModule("@zaytra/service-config", () => ({ serviceHasRole: () => true }));
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  InjectBroker: () => () => {},
  ServiceBroker: class {},
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: { isInitialized } }));
const { Logger } = await import("@nestjs/common");
const { FileGarbageCollectorScheduler } = await import("./FileGarbageCollectorScheduler.js");

test("SC-gc1c a tick before the kernel is ready only warns", async () => {
  const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  const startScheduledWorkflow = jest.fn(async () => null);
  const scheduler = new FileGarbageCollectorScheduler({ startScheduledWorkflow } as never);
  isInitialized.mockReturnValue(false);
  await scheduler.handleGarbageCollection();
  expect(startScheduledWorkflow).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledTimes(1);
  isInitialized.mockReturnValue(true);
  await scheduler.handleGarbageCollection();
  expect(startScheduledWorkflow).toHaveBeenCalledTimes(1);
});
