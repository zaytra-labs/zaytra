import { jest } from "@jest/globals";
import type { AggregateMutationAudit } from "@zaytra/event-contracts";
import { emitEvent, emitPlatformEvent } from "../emitEvent";
import type { ServiceBroker } from "../ServiceBroker";

const idempotency = {
  source: "workflow" as const,
  workflowId: "parent",
  stepId: "emit",
  callId: "p1",
  organizationId: "org",
};

const audit = {} as AggregateMutationAudit;

function fakeBroker() {
  const runWorkflow = jest.fn(async () => ({ eventId: "e1" }));
  return { broker: { runWorkflow } as unknown as ServiceBroker, runWorkflow };
}

describe("emitEvent", () => {
  it("publishes a contracted event through events.emit", async () => {
    const { broker, runWorkflow } = fakeBroker();
    const event = {
      eventType: "projectUpdated" as const,
      payload: { projectId: "p1", audit },
      context: { organizationId: "org" },
      subject: { type: "project", id: "p1" },
      emitKey: "project:p1",
    };

    await emitEvent(broker, event, idempotency);
    await emitPlatformEvent(
      broker,
      { ...event, eventType: "roleCreated", payload: { projectId: "org", roleId: "r1", audit } },
      idempotency,
    );

    expect(runWorkflow).toHaveBeenNthCalledWith(1, "events.emit", event, idempotency, undefined);
    expect(runWorkflow).toHaveBeenNthCalledWith(
      2,
      "events.emit",
      expect.objectContaining({ eventType: "roleCreated" }),
      idempotency,
      undefined,
    );
  });

  // Compile-time checks: `tsc` fails if an expected error disappears.
  it("rejects publications without a matching contract at compile time", () => {
    const { broker } = fakeBroker();
    const base = { context: { organizationId: "org" }, subject: { type: "project", id: "p1" } };
    const publish = () => {
      void emitEvent(
        broker,
        {
          ...base,
          eventType: "projectUpdated",
          // @ts-expect-error the payload of projectUpdated requires an audit envelope
          payload: { projectId: "p1" },
          emitKey: "k",
        },
        idempotency,
      );
      void emitEvent(
        broker,
        {
          ...base,
          // @ts-expect-error internal platform events are not available to emitEvent
          eventType: "roleCreated",
          payload: { projectId: "o", audit },
          emitKey: "k",
        },
        idempotency,
      );
      void emitPlatformEvent(
        broker,
        {
          ...base,
          // @ts-expect-error an event type without a contract does not compile
          eventType: "projectArchived",
          payload: { projectId: "p1", audit },
          emitKey: "k",
        },
        idempotency,
      );
    };
    expect(publish).toBeInstanceOf(Function);
  });
});
