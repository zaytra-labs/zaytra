import assert from "node:assert/strict";
import { test } from "node:test";
import { measureAuthorization, observeAuthorization } from "@zaytra/rbac";
import { createObservabilityRuntime } from "../src/runtime.js";

test("authorization metrics record only bounded phases, sizes and outcomes", async () => {
  const runtime = createObservabilityRuntime({
    roles: ["api"],
    version: "test",
    commit: "test",
    config: {
      enabled: true,
      detail: "redacted",
      shutdown_timeout_ms: 1000,
      metrics: { enabled: true },
    },
  });
  runtime.init();
  try {
    assert.equal(await measureAuthorization("single", async () => false), false);
    await assert.rejects(
      measureAuthorization("gateway", async () => {
        throw new Error("private-selection");
      }),
    );
    observeAuthorization({ kind: "signature", bytes: 3021, permissions: 321 });
    const text = (await runtime.exposition())!.body;
    assert.match(text, /zaytra_admin_context_bytes_sum 3021/);
    assert.match(text, /zaytra_admin_context_permissions_sum 321/);
    assert.match(
      text,
      /zaytra_authorization_duration_seconds_count\{phase="single",outcome="success"\} 1/,
    );
    assert.match(
      text,
      /zaytra_authorization_duration_seconds_count\{phase="gateway",outcome="error"\} 1/,
    );
    assert.doesNotMatch(text, /private-selection/);
  } finally {
    runtime.dispose();
  }
});
