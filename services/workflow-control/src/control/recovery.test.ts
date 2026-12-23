import assert from "node:assert/strict";
import { test } from "node:test";
import type { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";
import { validateResponse, validateRecoveryCommand } from "../api/websocket/protocolValidation.js";
import { conductorMessageTypes } from "../api/websocket/conductorWebSocketProtocol.js";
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
      candidates: async () => [{ id: "healthy" }],
      openRequest: async (input: { command: unknown }) => commands.push(input.command),
      requestResult: async () => ({
        completed: true,
        response:
          commands.length === 2
            ? { type: "recovery", request_id: "response", success: true }
            : {
                type: "exist_pending_workflows",
                request_id: "response",
                exist: commands.length === 1,
              },
      }),
      removeRequest: async () => {},
    },
  };
  const router = new CommandRouter(repository as unknown as Repository, "node", 1_000);
  return { router, repository, states, locks, commands };
}

test("SC-wfr3: recovery rechecks unfinished work and retires only after a fresh empty response", async () => {
  const { router, states, locks, commands } = fixture();
  await router.recover("application", "incarnation");
  assert.deepEqual(states, []);
  assert.deepEqual(commands, [
    { type: "exist_pending_workflows", executor_id: "executor", application_version: "v1" },
    { type: "recovery", executor_ids: ["executor"] },
  ]);
  await router.recover("application", "incarnation");
  assert.deepEqual(commands[2], commands[0]);
  assert.deepEqual(states, ["RETIRED"]);
  assert.equal(locks.filter((query) => query.includes("pg_advisory_unlock")).length, 2);
});

test("SC-wfr2: a failed recovery is sent again after a fresh check when a recipient appears", async () => {
  const { router, repository, states, commands } = fixture();
  const answer = repository.control.requestResult;
  repository.control.requestResult = async () =>
    commands.length === 2
      ? ({ completed: true, error: "Executor WebSocket disconnected" } as never)
      : {
          completed: true,
          response: { type: "exist_pending_workflows", request_id: "r", exist: true },
        };
  await assert.rejects(router.recover("application", "incarnation"), /WebSocket disconnected/);
  repository.control.candidates = async () => [];
  await assert.rejects(router.recover("application", "incarnation"), /NO_HEALTHY_EXECUTOR/);
  assert.equal(commands.length, 2);

  commands.length = 0;
  repository.control.candidates = async () => [{ id: "replacement" }];
  repository.control.requestResult = answer;
  await router.recover("application", "incarnation");
  assert.deepEqual(commands, [
    { type: "exist_pending_workflows", executor_id: "executor", application_version: "v1" },
    { type: "recovery", executor_ids: ["executor"] },
  ]);
  assert.deepEqual(states, []);
});

test("losing a recipient after candidate selection never retires unfinished work", async () => {
  const { router, repository, states, locks } = fixture();
  repository.control.candidates = async () => [];
  await assert.rejects(
    router.recover("application", "incarnation"),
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
  );
  return { controllers, calls };
}

test("SC-x6dp: recovery starts in the same expire pass that made the incarnation DEAD", async () => {
  const { controllers, calls } = pass();
  await controllers.tick();
  assert.deepEqual(calls, ["expire", "deadCandidates", "recover:application/incarnation"]);
});

test("SC-wfch: only the handshake, pending probe and recovery belong to Conductor", () => {
  assert.deepEqual(conductorMessageTypes, ["executor_info", "recovery", "exist_pending_workflows"]);
  validateResponse({
    type: "executor_info",
    request_id: "handshake",
    executor_id: "worker",
    application_version: "v1",
    hostname: "host",
    language: "typescript",
    dbos_version: "4",
  });
  validateRecoveryCommand({
    type: "exist_pending_workflows",
    executor_id: "worker",
    application_version: "v1",
  });
  validateRecoveryCommand({ type: "recovery", executor_ids: ["worker"] });
  for (const type of ["list_workflows", "cancel", "fork_workflow", "retention", "alert"]) {
    assert.throws(() => validateRecoveryCommand({ type }), /Invalid recovery command/);
    assert.throws(
      () => validateResponse({ type, request_id: "foreign", success: true }),
      /PROTOCOL_ERROR/,
    );
  }
  assert.throws(() => validateRecoveryCommand({ type: "recovery", executor_ids: ["a", "b"] }));
  assert.throws(() => validateResponse({ type: "exist_pending_workflows", request_id: "probe" }));
});

test("a mismatched probe response cannot retire a dead executor", async () => {
  const { router, repository, states } = fixture();
  repository.control.requestResult = async () => ({
    completed: true,
    response: { type: "recovery", request_id: "unexpected", success: true },
  });
  await assert.rejects(router.recover("application", "incarnation"), /EXECUTOR_REQUEST_FAILED/);
  assert.deepEqual(states, []);
});
