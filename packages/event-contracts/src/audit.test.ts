import assert from "node:assert/strict";
import { test } from "node:test";
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit, registerAuditedEventTypes } from "./audit.js";
import { aggregateMutationAuditSchema } from "./audit-schema.js";

registerAuditedEventTypes(["monitorCreated"]);
registerGlobalIdTypes({ Monitor: 1100 });

const envelope = {
  projectId: "project-1",
  action: "CREATE" as const,
  command: "createMonitor",
  aggregate: { type: "Monitor", id: "monitor-1" },
  operations: [],
};

test("SC-a7n8: an unregistered identity type is rejected before the event is published", () => {
  assert.throws(
    () =>
      aggregateMutationAudit("monitorCreated", {
        ...envelope,
        aggregate: { type: "Monitro", id: "monitor-1" },
      }),
    /aggregate\.type: Audit identity type must be a registered Global ID type/,
  );
  assert.throws(
    () =>
      aggregateMutationAudit("monitorCreated", {
        ...envelope,
        operations: [
          {
            position: 0,
            type: "link",
            action: "LINK",
            target: { type: "Incident", id: "incident-1" },
            changes: [],
          },
        ],
      }),
    /operations\.0\.target\.type/,
  );
});

test("SC-a7n5, SC-a7n6: a registered project type and an empty operation list are accepted", () => {
  const audit = aggregateMutationAudit("monitorCreated", envelope);
  assert.deepEqual(audit, {
    kind: "aggregate-mutation",
    schemaVersion: 1,
    scope: "PROJECT",
    ...envelope,
  });
  assert.equal(aggregateMutationAuditSchema.safeParse(audit).success, true);
});

test("SC-a7n4: an invalid envelope fails the producer and names the field", () => {
  const position = { type: "monitor", action: "UPDATE" as const, changes: [] };
  assert.throws(
    () =>
      aggregateMutationAudit("monitorCreated", {
        ...envelope,
        operations: [
          { ...position, position: 0 },
          { ...position, position: 0 },
        ],
      }),
    /Invalid audit envelope for monitorCreated: operations: Audit operation positions must be unique/,
  );
  assert.throws(
    () =>
      aggregateMutationAudit("monitorCreated", {
        ...envelope,
        aggregate: { type: "bad type", id: "monitor-1" },
      }),
    /aggregate\.type/,
  );
});

test("SC-a7n4: a visible value rejects undefined and preserves null through JSON delivery", () => {
  const build = (value: unknown) =>
    aggregateMutationAudit("monitorCreated", {
      ...envelope,
      operations: [
        {
          position: 0,
          type: "monitor",
          action: "UPDATE",
          changes: [{ path: "displayName", kind: "SET", after: { state: "VISIBLE", value } }],
        },
      ],
    });

  assert.throws(() => build(undefined), /operations\.0\.changes\.0\.after\.value/);
  const delivered = aggregateMutationAuditSchema.parse(JSON.parse(JSON.stringify(build(null))));
  assert.deepEqual(delivered.operations[0]?.changes[0]?.after, { state: "VISIBLE", value: null });
});

test("SC-a7n4: an invalid application sequence names the field instead of throwing SyntaxError", () => {
  const application = {
    groupId: "group-1",
    positions: [0],
    subject: { type: "Monitor", id: "monitor-1" },
    appliedAt: "2026-12-11T00:00:00Z",
  };
  for (const applicationSequence of ["invalid", "9223372036854775808"]) {
    assert.throws(
      () =>
        aggregateMutationAudit("monitorCreated", {
          ...envelope,
          applications: [{ ...application, applicationSequence }],
        }),
      /Invalid audit envelope for monitorCreated: applications\.0\.applicationSequence/,
    );
  }
});

test("an unlisted event type is rejected before the envelope is checked", () => {
  assert.throws(
    () => aggregateMutationAudit("monitorDeleted", envelope),
    /Event type monitorDeleted is not subscribed by Audit/,
  );
});
