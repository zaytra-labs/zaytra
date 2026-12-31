import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionRegistry, BrokerTransportError, ServiceBroker } from "@zaytra/service-runtime";
import type { OperatorContext } from "@zaytra/request-context";
import { InspectionActions } from "../api/InspectionActions.js";
import { inspectPayload } from "./inspection.js";
import { projectPayload } from "../repositories/redaction.js";
import { dependencyHealth } from "./health.js";

const id = "1733000000000-" + "a".repeat(64);
const operator = { subject: "owner", role: "Owner", roleEpoch: 5 } as OperatorContext;
const input = { id, reason: "Investigate delivery" };

test("SC-wi11 the broker exports only inspection actions, including to an Owner", () => {
  const registry = new ActionRegistry();
  const broker = new ServiceBroker(registry, { serviceName: "workflow-control" });
  new InspectionActions(broker, {} as never).onModuleInit();
  assert.deepEqual(registry.list().sort(), [
    "workflow-control.auditedPayload",
    "workflow-control.dependencyHealth",
    "workflow-control.executors",
    "workflow-control.runs",
    "workflow-control.topology",
  ]);
  assert.equal(registry.has("workflow-control.cancel"), false);
  assert.equal(registry.has("workflow-control.resume"), false);
});

test("SC-wi12 missing history cannot start work or disclose a payload", async () => {
  let live = 0;
  const result = await inspectPayload(
    { call: async () => assert.fail() },
    {
      runs: async () => ({ items: [], nextCursor: null }),
      redactedPayload: async () => assert.fail(),
    },
    operator,
    input,
    async () => {
      live++;
    },
  );
  assert.equal(live, 1);
  assert.equal(result, null);
});

test("SC-wi13 reason, receipt and fresh authority precede the payload read", async () => {
  const sequence: string[] = [];
  const actions: { actionId: string; reason: string; target: string }[] = [];
  const repository = {
    runs: async () => {
      sequence.push("metadata");
      return { items: [{ id }], nextCursor: null };
    },
    redactedPayload: async () => {
      sequence.push("disclose");
      return { input: null, output: null, failed: false };
    },
  } as never;
  const authorize = async () => {
    sequence.push("live");
  };
  const broker = {
    call: async (name: string, value: (typeof actions)[number]) => {
      assert.equal(name, "audit.recordPlatformAction");
      actions.push(value);
      sequence.push("audit");
      if (actions.length === 1) {
        throw new BrokerTransportError("lost confirmation");
      }
      return { actionId: value.actionId };
    },
  } as never;
  await assert.rejects(
    inspectPayload(broker, repository, operator, { id, reason: " " }, authorize),
  );
  assert.deepEqual(sequence, ["live"]);
  sequence.length = 0;
  const result = await inspectPayload(broker, repository, operator, input, authorize);
  assert.equal(result?.id, id);
  assert.deepEqual(sequence, ["live", "metadata", "audit", "audit", "live", "disclose"]);
  assert.deepEqual(actions[0], actions[1]);
  assert.equal(actions[0]!.target, "run:" + id);
  assert.equal(actions[0]!.reason, input.reason);

  for (const call of [
    async () => ({ actionId: "foreign" }),
    async () => {
      throw Error("offline");
    },
  ]) {
    sequence.length = 0;
    await assert.rejects(inspectPayload({ call } as never, repository, operator, input, authorize));
    assert.deepEqual(sequence, ["live", "metadata"]);
  }
  sequence.length = 0;
  await assert.rejects(
    inspectPayload(broker, repository, operator, input, async () => {
      if (sequence.includes("audit")) {
        throw Error("access revoked");
      }
      await authorize();
    }),
    /access revoked/,
  );
  assert.deepEqual(sequence, ["live", "metadata", "audit"]);
});

test("SC-wi14 projects only bounded fields of the business argument and never raw failure data", () => {
  const raw = JSON.stringify({
    __dbos_serializer: "superjson",
    json: [
      {
        change: { kind: "setHold", reason: "private" },
        email: "private",
        source: "private",
        operations: ["private"],
      },
      { grant: "private", active: true },
      "private",
    ],
    meta: { values: "private" },
  });
  assert.deepEqual(JSON.parse(projectPayload(raw, true)!), {
    change: { kind: "setHold", redacted: true },
    operationsCount: 1,
    redacted: true,
  });
  assert.deepEqual(JSON.parse(projectPayload("malformed-private", true)!), { redacted: true });
  assert.deepEqual(JSON.parse(projectPayload('{"state":"PURGED","error":"private"}', false)!), {
    state: "PURGED",
    redacted: true,
  });
  assert.equal(projectPayload(null, false), null);
});

test("SC-wi15 dependency failures are isolated and safe to display", async () => {
  const rows = await dependencyHealth({ execute: async () => [] } as never, {
    call: async () => {
      throw Error("private diagnostic");
    },
  });
  assert.deepEqual(
    rows.map(({ dependency, state }) => [dependency, state]),
    [
      ["PostgreSQL (workflows)", "HEALTHY"],
      ["S3 (Media)", "UNAVAILABLE"],
    ],
  );
  assert.ok(!JSON.stringify(rows).includes("private"));
});
