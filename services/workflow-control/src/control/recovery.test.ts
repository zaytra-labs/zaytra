import assert from "node:assert/strict";
import { test } from "node:test";
import type { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";
import { Controllers } from "./controllers.js";
import { ControlError } from "./errors.js";

function fixture() {
  const states: string[] = [];
  const locks: string[] = [];
  const commands: unknown[] = [];
  const target = { id: "incarnation", executorId: "executor", applicationVersion: "v1" };
  const repository = {
    client: {
      connect: async () => ({
        query: async (sql: string) => {
          locks.push(sql);
          return { rows: [{ acquired: true }] };
        },
        release() {},
      }),
    },
    executors: {
      findLifecycleTarget: async () => target,
      setState: async (_application: string, _incarnation: string, state: string) =>
        states.push(state),
    },
    control: {
      isDead: async () => true,
      auditAttempt: async () => {},
      auditResult: async () => {},
      candidates: async () => [{ id: "healthy" }],
      openRequest: async (input: { command: unknown }) => commands.push(input.command),
      requestResult: async () => ({
        completed: true,
        response: { type: "recovery", request_id: "response", success: true },
      }),
      removeRequest: async () => {},
    },
  };
  const router = new CommandRouter(repository as unknown as Repository, "node", 1_000);
  return { router, repository, states, locks, commands };
}

test("recovery rechecks unfinished work and retires only after a fresh empty response", async () => {
  const { router, states, locks, commands } = fixture();
  let probes = 0;
  router.read = (async () => ({ exist: ++probes === 1 })) as typeof router.read;
  await router.recover("application", "incarnation", { actor: "control-plane:recovery" });
  assert.deepEqual(states, []);
  assert.deepEqual(commands, [{ type: "recovery", executor_ids: ["executor"] }]);
  await router.recover("application", "incarnation", { actor: "control-plane:recovery" });
  assert.equal(probes, 2);
  assert.deepEqual(states, ["RETIRED"]);
  assert.equal(locks.filter((query) => query.includes("pg_advisory_unlock")).length, 2);
});

test("losing a recipient after candidate selection never retires unfinished work", async () => {
  const { router, states, locks } = fixture();
  router.read = async () => {
    throw new ControlError("NO_HEALTHY_EXECUTOR", 503);
  };
  await assert.rejects(
    router.recover("application", "incarnation", { actor: "control-plane:recovery" }),
    (error: unknown) => error instanceof ControlError && error.code === "NO_HEALTHY_EXECUTOR",
  );
  assert.deepEqual(states, []);
  assert.equal(locks.at(-1)?.includes("pg_advisory_unlock"), true);
});

function pass() {
  const calls: string[] = [];
  let dead = false;
  const repository = {
    control: {
      expire: async () => {
        calls.push("expire");
        dead = true;
      },
      deadCandidates: async () => {
        calls.push("deadCandidates");
        return dead ? [{ application_id: "application", id: "incarnation" }] : [];
      },
      duePolicies: async () => {
        calls.push("duePolicies");
        return [
          { application_id: "application", system_schema: "dbos", workflow_timeout_seconds: null },
        ];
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
    recover: async (application: string, incarnation: string) => {
      calls.push(`recover:${application}/${incarnation}`);
    },
  };
  const controllers = new Controllers(
    repository as unknown as Repository,
    router as unknown as CommandRouter,
    (message) => assert.fail(message),
    { policyObservation: false },
  );
  return { controllers, calls };
}

test("SC-x6dp: recovery starts in the same expire pass that made the incarnation DEAD", async () => {
  const { controllers, calls } = pass();
  await controllers.tick();
  assert.deepEqual(calls.slice(0, 3), [
    "expire",
    "deadCandidates",
    "recover:application/incarnation",
  ]);
});

test("SC-x6dp: a due policy runs history cleanup in the expire pass", async () => {
  const { controllers, calls } = pass();
  await controllers.tick();
  assert.deepEqual(calls.slice(3), ["duePolicies", "cleanup"]);
});
