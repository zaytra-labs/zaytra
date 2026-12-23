import { expect, it } from "@jest/globals";
import { registerAuditContract, aggregateMutationAudit } from "@zaytra/event-contracts";
import { auditPublications } from "../AuditPublication.js";

const eventType = "organizationUpdated";
registerAuditContract(eventType, {
  service: "iam",
  scope: "ORGANIZATION",
  targets: ["Organization", "Role"],
  commands: ["organizationUpdate"],
  visiblePaths: [],
});
const subject = { type: "Organization", id: "org" };
const event = {
  eventType,
  subject,
  eventId: "integration",
  emitKey: "key",
  source: "iam",
  payload: { organizationId: "org", affectedUserIds: ["other"] },
  timestamp: "",
  context: { organizationId: "org", correlationId: "trace" },
};
const application = {
  subject,
  groupId: "one",
  positions: [0, 2],
  appliedAt: "2026-01-01T00:00:00.000Z",
  applicationSequence: "8",
};
const audit = aggregateMutationAudit(eventType, {
  aggregate: subject,
  scope: "ORGANIZATION",
  projectId: null,
  command: "organizationUpdate",
  action: "UPDATE",
  applications: [application],
  operations: [0, 2].map((position) => ({
    position,
    action: "UPDATE",
    type: "roleUpdate",
    target: { type: "Role", id: "role-" + position },
    changes: [],
  })),
});

it("SC-aj31 preserves one applied group across multiple role notifications and replay", () => {
  const facts = auditPublications(event, audit, "command");
  expect(facts).toHaveLength(1);
  expect(facts[0]?.payload.audit.operations.map((op) => op.position)).toEqual([0, 2]);
  expect(facts[0]?.payload).not.toHaveProperty("affectedUserIds");
  expect(auditPublications({ ...event, eventId: "other" }, audit, "command")[0]?.eventId).toBe(
    facts[0]?.eventId,
  );
  expect(auditPublications({ ...event, eventType: "roleUpdated" })).toEqual([]);
  expect(() => auditPublications({ ...event, source: "media" }, audit, "command")).toThrow();
  expect(() => auditPublications(event)).toThrow();
});
it("SC-aj32 splits independent applications without renumbering operations", () => {
  const applications = [0, 2].map((position) => ({
    ...application,
    positions: [position],
    groupId: String(position),
    applicationSequence: String(position + 1),
  }));
  const facts = auditPublications(event, { ...audit, applications }, "cmd");
  expect(facts.map((f) => f.payload.audit.operations.map((op) => op.position))).toEqual([[0], [2]]);
  expect(facts[0]?.eventId).not.toBe(facts[1]?.eventId);
});

it("SC-aj31 rejects visible values that the producer did not declare", () => {
  const operations = audit.operations.map((op) => ({
    ...op,
    changes: [
      {
        path: "private",
        kind: "SET" as const,
        after: { state: "VISIBLE" as const, value: "not permitted" },
      },
    ],
  }));
  expect(() => auditPublications(event, { ...audit, operations }, "command")).toThrow(
    "Undeclared visible audit value",
  );
});

it("SC-pa66 binds private instance facts to the command, actor and declared producer", () => {
  registerAuditContract("operatorAccessChanged", {
    service: "iam",
    scope: "INSTANCE",
    privateOnly: true,
    targets: ["User"],
    commands: ["inviteOperator"],
    visiblePaths: [],
  });
  const subject = { type: "User", id: "target" };
  const input = {
    ...event,
    subject,
    context: { instanceId: "deployment", correlationId: "trace" },
    payload: {},
    actor: { type: "user" as const, id: "owner" },
    eventType: "operatorAccessChanged",
  };
  const mutation = aggregateMutationAudit(input.eventType, {
    scope: "INSTANCE",
    projectId: null,
    platform: { source: "OPERATOR", role: "Owner", roleEpoch: 5 },
    action: "UPDATE",
    command: "inviteOperator",
    aggregate: subject,
    operations: [{ position: 2, type: "inviteOperator", action: "UPDATE", changes: [] }],
    applications: [{ ...application, subject, positions: [2] }],
  });
  const first = auditPublications(input, mutation, "command");
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({
    eventType: "auditFactRecorded",
    actor: input.actor,
    context: input.context,
  });
  expect(auditPublications({ ...input, eventId: "retry" }, mutation, "command")[0]?.eventId).toBe(
    first[0]?.eventId,
  );
  expect(() => auditPublications({ ...input, source: "customer" }, mutation, "command")).toThrow();
  expect(() =>
    auditPublications({ ...input, context: event.context }, mutation, "command"),
  ).toThrow();
  expect(() =>
    auditPublications({ ...input, actor: { type: "system" } }, mutation, "command"),
  ).toThrow();
});
