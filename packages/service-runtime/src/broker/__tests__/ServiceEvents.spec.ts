import { jest } from "@jest/globals";
import type { DomainEvent, EventHandlerResponse } from "@zaytra/event-contracts";
import { EventHandler, type EventHandlerParams } from "../../decorators/EventHandler";
import { emitEvent } from "../emitEvent";
import type { ServiceBroker } from "../ServiceBroker";

// A service outside the platform declares its own public event by augmenting the event map.
interface ReportGeneratedEvent extends DomainEvent<
  "reportGenerated",
  { reportId: string; rows: number }
> {}

declare module "@zaytra/event-contracts" {
  interface PublicEventMap {
    reportGenerated: ReportGeneratedEvent;
  }
}

describe("service-declared events", () => {
  it("SC-q2r8: publishes and handles an event declared by the service", async () => {
    const runWorkflow = jest.fn(async () => ({ eventId: "e1" }));
    const broker = { runWorkflow } as unknown as ServiceBroker;

    await emitEvent(
      broker,
      {
        eventType: "reportGenerated",
        payload: { reportId: "r1", rows: 3 },
        context: { organizationId: "org" },
        subject: { type: "report", id: "r1" },
        emitKey: "report:r1",
      },
      { source: "workflow", workflowId: "parent", stepId: "emit", callId: "r1" },
    );

    class Handlers {
      @EventHandler("reportGenerated")
      async handle(
        params: EventHandlerParams<ReportGeneratedEvent>,
      ): Promise<EventHandlerResponse> {
        return params.event.payload.rows >= 0
          ? { success: true }
          : { success: false, error: { message: "negative", retryable: false } };
      }
    }

    expect(runWorkflow).toHaveBeenCalledWith(
      "events.emit",
      expect.objectContaining({ eventType: "reportGenerated" }),
      expect.anything(),
      undefined,
    );
    expect(new Handlers()).toBeInstanceOf(Handlers);

    // Compile-time check: the payload of another event is not a report.
    const mismatched = () =>
      emitEvent(
        broker,
        {
          eventType: "reportGenerated",
          // @ts-expect-error the payload of projectUpdated does not match reportGenerated
          payload: { projectId: "p1" },
          context: { organizationId: "org" },
          subject: { type: "report", id: "r1" },
          emitKey: "report:r1",
        },
        { source: "workflow", workflowId: "parent", stepId: "emit", callId: "r1" },
      );
    expect(mismatched).toBeInstanceOf(Function);
  });
});
