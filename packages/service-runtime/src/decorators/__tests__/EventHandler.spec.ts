import "reflect-metadata";
import type {
  EventHandlerResponse,
  EventOf,
  FileDeletedEvent,
  ProjectUpdatedEvent,
} from "@zaytra/event-contracts";
import {
  assertEventHandlerTypes,
  BatchEventHandler,
  BATCH_EVENT_HANDLER_METADATA_KEY,
  EventHandler,
  EVENT_HANDLER_METADATA_KEY,
  type BatchEventHandlerParams,
  type EventHandlerMetadata,
  type EventHandlerParams,
} from "../EventHandler.js";

describe("EventHandler decorators", () => {
  it("normalizes one type and a list of types to exact event types", () => {
    class Handlers {
      @EventHandler("fileDeleted")
      async one(): Promise<void> {}

      @BatchEventHandler(["fileCreated", "fileUpdated"], { retry: { maxAttempts: 5 } })
      async many(): Promise<void> {}
    }

    const single = Reflect.getMetadata(
      EVENT_HANDLER_METADATA_KEY,
      Handlers.prototype,
      "one",
    ) as EventHandlerMetadata;
    const batch = Reflect.getMetadata(
      BATCH_EVENT_HANDLER_METADATA_KEY,
      Handlers.prototype,
      "many",
    ) as EventHandlerMetadata;

    expect(single).toEqual({
      eventTypes: ["fileDeleted"],
      retryPolicy: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 },
    });
    expect(batch).toEqual({
      eventTypes: ["fileCreated", "fileUpdated"],
      retryPolicy: { maxAttempts: 5, intervalSeconds: 1, backoffRate: 2 },
    });
  });

  // The checks below are compile-time: `tsc` fails if an expected error disappears.
  it("SC-c8q4: types the handler input by the contract of the subscribed types", () => {
    class Handlers {
      @EventHandler("projectUpdated")
      async typed(params: EventHandlerParams<ProjectUpdatedEvent>): Promise<EventHandlerResponse> {
        const projectId: string = params.event.payload.projectId;
        return projectId ? { success: true } : { success: false, error: noop };
      }

      @BatchEventHandler(["fileCreated", "fileDeleted"])
      async union(
        params: BatchEventHandlerParams<EventOf<"fileCreated" | "fileDeleted">>,
      ): Promise<EventHandlerResponse> {
        return params.events.every((event) => event.payload.fileId)
          ? { success: true }
          : { success: false, error: noop };
      }

      // @ts-expect-error a handler of projectUpdated cannot declare the payload of fileDeleted
      @EventHandler("projectUpdated")
      async mismatched(_params: { event: FileDeletedEvent }): Promise<void> {}

      // @ts-expect-error internal platform events are not available to EventHandler
      @EventHandler("roleCreated")
      async internal(): Promise<void> {}

      // @ts-expect-error an event type without a contract does not compile
      @EventHandler("projectArchived")
      async unknown(): Promise<void> {}
    }

    expect(Reflect.getMetadata(EVENT_HANDLER_METADATA_KEY, Handlers.prototype, "typed")).toEqual(
      expect.objectContaining({ eventTypes: ["projectUpdated"] }),
    );
  });

  it("accepts distinct non-empty exact types", () => {
    expect(() => assertEventHandlerTypes(["a", "b"], "H.m")).not.toThrow();
  });

  it.each([
    [[], "must declare at least one event type"],
    [["*"], "cannot subscribe to all events"],
    [[""], "declares an empty event type"],
    [["  "], "declares an empty event type"],
    [["fileCreated", "fileCreated"], "more than once"],
  ])("rejects %j", (eventTypes, message) => {
    expect(() => assertEventHandlerTypes(eventTypes, "H.m")).toThrow(message);
  });
});

const noop = { message: "missing", retryable: false };
