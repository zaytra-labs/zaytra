import { expect, it, jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import * as runtime from "@zaytra/service-runtime";
import * as config from "@zaytra/service-config";
import {
  aggregateMutationAudit,
  publicationIdentity,
  registerAuditContract,
  type DomainEvent,
} from "@zaytra/event-contracts";
import { runtimeDeclaration } from "../runtime-declaration.js";

const dbos = { workflowID: "" };
const executeScript = jest.fn(
  async (_script: unknown, input: { event: DomainEvent; facts: DomainEvent[] }) => ({
    eventId: input.event.eventId,
    eventSequence: 1,
    timestamp: "2026-01-01T00:00:00.000Z",
  }),
);
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  DBOS: dbos,
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  Workflow: () => () => {},
  createTransactionalStep: () => () => {},
}));
jest.unstable_mockModule("@zaytra/service-config", () => ({
  ...config,
  collectContributions: () => [],
  getConfig: () => ({}),
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({
  Kernel: { getInstance: () => ({ executeScript }) },
}));
const { EventEmitWorkflow } = await import("../workflows/EventEmitWorkflow.js");

it("SC-egr1 preserves event and audit identities after a failed dispatch enqueue", async () => {
  expect(runtimeDeclaration.workflows.find((w) => w.name === "events.emit")?.commandRecovery).toBe(
    "identity",
  );
  const eventType = "operations.entitlementsApplied";
  registerAuditContract(eventType, { service: "operations", scope: "ORGANIZATION" });
  const organizationId = randomUUID();
  const subject = { type: "Organization", id: organizationId };
  const emitKey = randomUUID();
  const commandId = runtime.buildIdempotencyKey("events.emit", {
    source: "workflow",
    workflowId: emitKey,
    stepId: "publish",
    organizationId,
  });
  const input = {
    source: "operations",
    eventType,
    emitKey,
    commandId: emitKey,
    subject,
    actor: { type: "system" as const, id: "billing" },
    context: { organizationId },
    payload: { organizationId },
    audit: aggregateMutationAudit(eventType, {
      aggregate: subject,
      scope: "ORGANIZATION",
      projectId: null,
      action: "UPDATE",
      command: "applyEntitlements",
      operations: [{ position: 0, type: "applyEntitlements", action: "UPDATE", changes: [] }],
    }),
  };
  const context = {
    callerService: "operations",
    scope: { kind: "organization" as const, instanceId: "test", organizationId },
    commandId,
    requestHash: "same-request",
  };
  const startWorkflow = jest
    .fn(async () => ({ workflowId: "dispatch", status: "started" }))
    .mockRejectedValueOnce(new Error("enqueue failed"));
  const workflow = new EventEmitWorkflow({ startWorkflow, hasAction: () => true } as never);
  dbos.workflowID = commandId;
  await expect(workflow.run(input, context)).rejects.toThrow("enqueue failed");
  dbos.workflowID = commandId + ":r2";
  const result = await workflow.run(input, context);
  expect(result.eventId).toBe(
    publicationIdentity({
      eventType,
      emitKey,
      organizationId,
      parentWorkflowId: commandId,
    }).eventId,
  );
  expect(executeScript).toHaveBeenCalledTimes(2);
  const first = executeScript.mock.calls[0]![1];
  expect(first.facts).toHaveLength(1);
  expect(first.facts[0]!.payload).toMatchObject({ commandId: emitKey });
  expect(executeScript.mock.calls[1]![1]).toEqual(first);
});

it("SC-v5n1 stores and dispatches nothing without a command identity or an emitKey", async () => {
  executeScript.mockClear();
  const startWorkflow = jest.fn();
  const workflow = new EventEmitWorkflow({ startWorkflow, hasAction: () => true } as never);
  const context = { organizationId: randomUUID() };
  const event = {
    eventType: "probeHappened",
    emitKey: "probe",
    source: "search",
    context,
    subject: { type: "Probe", id: "probe" },
    payload: {},
  };
  const execution = {
    callerService: "search",
    scope: { kind: "organization" as const, instanceId: "test", ...context },
    commandId: "command",
    requestHash: "hash",
  };
  dbos.workflowID = "command";
  await expect(workflow.run(event)).rejects.toThrow("Missing event publication identity");
  for (const emitKey of ["", "  "]) {
    await expect(workflow.run({ ...event, emitKey }, execution)).rejects.toThrow(
      "emitKey is required",
    );
  }
  expect(executeScript).not.toHaveBeenCalled();
  expect(startWorkflow).not.toHaveBeenCalled();
});
