import assert from "node:assert/strict";
import { test } from "node:test";
import type { Config } from "./schema.js";
import { resolveWorkflowControlConfig } from "./workflow-control.js";

function config(conductor: number | undefined, owner = "control"): Config {
  return {
    global: { environment: "production", runtime: "worker", instance: "one" },
    services: { "workflow-control": { ports: { conductor } }, orders: {} },
    runtimes: {
      [owner]: {
        services: ["workflow-control"],
        roles: ["api"],
        broker: { base_url: "http://control.internal:4000" },
      },
      worker: { services: ["orders"], roles: ["worker"] },
    },
    workflows: { app_name: "zaytra", schema: "dbos", admission_secret: "s".repeat(32) },
  } as unknown as Config;
}

test("SC-wfcl: every start resolves the same address and key, an invalid configuration fails", () => {
  const first = resolveWorkflowControlConfig(config(4100), {});
  assert.equal(first.url, "ws://control.internal:4100/conductor/v1alpha1");
  assert.match(first.conductorKey, /^[0-9a-f]{64}$/);
  assert.deepEqual(resolveWorkflowControlConfig(config(4100), {}), first);

  assert.throws(
    () => resolveWorkflowControlConfig(config(undefined), {}),
    /workflow-control\.ports\.conductor/,
  );
  const ownerless = config(4100);
  delete (ownerless.runtimes as Record<string, unknown>).control;
  assert.throws(() => resolveWorkflowControlConfig(ownerless, {}), /workflow-control/);
  for (const url of ["http://control:4100", "ws://user:secret@control:4100", "ws://control/?a=1"]) {
    assert.throws(
      () => resolveWorkflowControlConfig(config(4100), { DBOS_CONDUCTOR_URL: url }),
      /DBOS_CONDUCTOR_URL must be a WebSocket base URL/,
    );
  }
});
