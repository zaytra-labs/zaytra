import assert from "node:assert/strict";
import { test } from "node:test";
import type { Policy } from "../repositories/ControlRepository.js";
import type { Repository } from "../repositories/Repository.js";
import type { CommandRouter } from "./commandRouter.js";
import { Controllers } from "./controllers.js";

function policy(overrides: Partial<Policy> = {}): Policy {
  return {
    application_id: "application",
    application_name: "application",
    system_schema: "dbos",
    workflow_timeout_seconds: 600,
    alert_pending_threshold: 1,
    target_queue_depth: 2,
    min_executors: 1,
    max_executors: 10,
    ...overrides,
  } as Policy;
}

function pass(policies: Policy[], options?: { policyObservation: boolean }) {
  const calls: string[] = [];
  const warnings: string[] = [];
  const observations: unknown[] = [];
  const repository = {
    control: {
      expire: async () => {},
      deadCandidates: async () => [],
      duePolicies: async () => policies,
      observePolicy: async (_application: string, observation: unknown) => {
        observations.push(observation);
      },
    },
    history: {
      schema: "dbos",
      cleanup: async () => {
        calls.push("cleanup");
        return {};
      },
    },
  };
  const router = {
    read: async (_application: string, command: { type: string }) => {
      calls.push(`read:${command.type}`);
      return { output: [{ count: 3 }] };
    },
    request: async (application: string, command: { type: string; name?: string }) => {
      calls.push(`request:${application}:${command.type}${command.name ? `:${command.name}` : ""}`);
      return {};
    },
  };
  const controllers = new Controllers(
    repository as unknown as Repository,
    router as unknown as CommandRouter,
    (message) => warnings.push(message),
    options,
  );
  return { controllers, calls, warnings, observations };
}

test("SC-wfcq: without explicit enabling, policy does not read aggregates but cleans history and timeouts", async () => {
  const { controllers, calls, observations } = pass([policy()]);
  await controllers.tick();
  assert.deepEqual(calls, ["request:application:retention", "cleanup"]);
  assert.deepEqual(observations, []);
});

test("SC-wfcq: enabled observation stores pending, alert and the recommendation", async () => {
  const { controllers, calls, observations } = pass([policy()], { policyObservation: true });
  await controllers.tick();
  assert.deepEqual(calls, [
    "read:get_workflow_aggregates",
    "request:application:alert:pending_workflows",
    "request:application:retention",
    "cleanup",
  ]);
  assert.equal(observations.length, 1);
  assert.deepEqual(
    { ...(observations[0] as Record<string, unknown>), observedAt: undefined },
    { observedAt: undefined, pending: 3, alert: true, desiredExecutors: 2 },
  );
});

test("SC-gcp8: an application with a different system schema is skipped with a warning", async () => {
  const { controllers, calls, warnings } = pass([
    policy({ application_name: "foreign", system_schema: "foreign_dbos" }),
    policy({ application_id: "local", workflow_timeout_seconds: null }),
  ]);
  await controllers.tick();
  assert.deepEqual(calls, ["request:application:retention", "cleanup"]);
  assert.deepEqual(warnings, [
    "Retention cleanup: foreign uses system schema foreign_dbos, not dbos",
  ]);
});

test("SC-gcp8: without a due policy of the main schema, cleanup does not start", async () => {
  const { controllers, calls, warnings } = pass([
    policy({ application_name: "foreign", system_schema: "foreign_dbos" }),
  ]);
  await controllers.tick();
  assert.equal(calls.includes("cleanup"), false);
  assert.equal(warnings.length, 1);
});
