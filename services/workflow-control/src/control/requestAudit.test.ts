import assert from "node:assert/strict";
import { test } from "node:test";
import type { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";

function fixture() {
  const audit: string[] = [];
  const repository = {
    applications: { findById: async () => ({ name: "application" }) },
    control: {
      auditAttempt: async (input: { command: { type: string } }) =>
        audit.push(`attempt:${input.command.type}`),
      auditResult: async () => audit.push("result"),
      candidates: async () => [{ id: "healthy" }],
      openRequest: async () => {},
      requestResult: async () => ({
        completed: true,
        error: null,
        response: { type: "list_queues", request_id: "response", output: [] },
      }),
      removeRequest: async () => {},
    },
  };
  const router = new CommandRouter(repository as unknown as Repository, "node", 1_000);
  return { router, audit };
}

test("SC-wfcm: reads do not create audit records", async () => {
  const { router, audit } = fixture();
  await router.read("application", { type: "list_queues" });
  await router.request("application", { type: "list_queues" }, { actor: "user" });
  assert.deepEqual(audit, []);
});

test("SC-wfcm: a mutating command records the attempt and the response", async () => {
  const { router, audit } = fixture();
  await router
    .request(
      "application",
      { type: "cancel", workflow_id: "workflow", cancel_children: false },
      { actor: "user" },
    )
    .catch(() => {});
  assert.deepEqual(audit, ["attempt:cancel", "result"]);
});
