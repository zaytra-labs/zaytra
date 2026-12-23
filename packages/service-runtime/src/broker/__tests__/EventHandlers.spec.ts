import { jest } from "@jest/globals";
import {
  BatchEventHandler,
  EventHandler,
  PlatformBatchEventHandler,
  PlatformEventHandler,
} from "../../decorators/EventHandler.js";
import { EventHandlers } from "../EventHandlers.js";
import type { ServiceBroker } from "../ServiceBroker.js";

function fakeBroker() {
  const register = jest.fn();
  return { broker: { register, serviceName: "tickets" } as unknown as ServiceBroker, register };
}

describe("EventHandlers registration", () => {
  it("SC-zdl5: registers one exact action per declared type for the same method", () => {
    class Handlers extends EventHandlers {
      @EventHandler(["fileCreated", "fileUpdated"])
      async handleOne(): Promise<void> {}

      @BatchEventHandler(["fileCreated", "fileUpdated"], { retry: { maxAttempts: 4 } })
      async handleMany(): Promise<void> {}
    }
    const { broker, register } = fakeBroker();

    new Handlers(broker).onModuleInit();

    expect(register.mock.calls.map(([action]) => action)).toEqual([
      "tickets.fileCreated",
      "tickets.fileUpdated",
      "tickets.fileCreated:batch",
      "tickets.fileUpdated:batch",
    ]);
    expect(register).toHaveBeenCalledWith("tickets.fileUpdated:batch", expect.any(Function), {
      retryPolicy: { maxAttempts: 4, intervalSeconds: 1, backoffRate: 2 },
    });
  });

  it("preserves the service prefix for dotted event types", () => {
    class Handlers extends EventHandlers {
      @PlatformEventHandler(["report.generated"])
      async single(): Promise<void> {}

      @PlatformBatchEventHandler(["report.schedule.updated"])
      async batch(): Promise<void> {}
    }
    const { broker, register } = fakeBroker();
    new Handlers(broker).onModuleInit();
    expect(register.mock.calls.map(([action]) => action)).toEqual([
      "tickets.report.generated",
      "tickets.report.schedule.updated:batch",
    ]);
  });

  it.each([
    ["catch-all", ["*"]],
    ["empty list", []],
    ["duplicate", ["fileCreated", "fileCreated"]],
  ])("SC-zdl5: rejects a %s declaration without registering actions", (_, eventTypes) => {
    class Handlers extends EventHandlers {
      @EventHandler("projectCreated")
      async valid(): Promise<void> {}

      @PlatformEventHandler(eventTypes)
      async invalid(): Promise<void> {}
    }
    const { broker, register } = fakeBroker();

    expect(() => new Handlers(broker).onModuleInit()).toThrow();
    expect(register).not.toHaveBeenCalled();
  });

  it("SC-zdl5: rejects two methods of the same kind for one type", () => {
    class Handlers extends EventHandlers {
      @EventHandler("fileDeleted")
      async first(): Promise<void> {}

      @EventHandler(["fileUpdated", "fileDeleted"])
      async second(): Promise<void> {}
    }
    const { broker, register } = fakeBroker();

    expect(() => new Handlers(broker).onModuleInit()).toThrow(
      "conflicts with Handlers.first for single event fileDeleted",
    );
    expect(register).not.toHaveBeenCalled();
  });

  it("allows single and batch methods for one type", () => {
    class Handlers extends EventHandlers {
      @EventHandler("fileDeleted")
      async single(): Promise<void> {}

      @BatchEventHandler("fileDeleted")
      async batch(): Promise<void> {}
    }
    const { broker, register } = fakeBroker();

    new Handlers(broker).onModuleInit();

    expect(register.mock.calls.map(([action]) => action)).toEqual([
      "tickets.fileDeleted",
      "tickets.fileDeleted:batch",
    ]);
  });
});
