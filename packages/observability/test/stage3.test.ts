import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createObservabilityRuntime,
  createWorkflowAdapter,
  createDependencyAdapter,
  publishQueueSnapshot,
  startBackgroundCollector,
  CollectorBudget,
} from "../src/index.js";
import { ExecutionObservers } from "../../workflow-runtime/src/lifecycle/ExecutionObservers.js";
import {
  configureProviderObservers,
  providerFactory,
} from "../../service-runtime/src/extensions/index.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 2000;
  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error("Fixture did not settle");
    }
    await delay(5);
  }
}
function runtime() {
  const result = createObservabilityRuntime({
    config: { enabled: true, metrics: { enabled: true }, shutdown_timeout_ms: 1000 },
    roles: ["worker"],
    version: "test",
    commit: "test",
  });
  result.init();
  return result;
}

test("workflow retries count physical attempts; durable/replay events do not double count", async () => {
  const rt = runtime();
  try {
    const observer = createWorkflowAdapter(rt.metrics!, [
      { service: "documents", workflow: "documents.import" },
    ]);
    observer.onDefinition!({ service: "documents", workflow: "documents.import", steps: ["save"] });
    const hooks = new ExecutionObservers({ observers: [observer, observer] });
    const end = hooks.begin({ boundary: "workflow", operation: "documents.import", phase: "body" });
    for (let attempt = 1; attempt <= 3; attempt++) {
      hooks.begin({
        boundary: "transactional-step",
        operation: "save",
        workflow: "documents.import",
        phase: "attempt",
        attempt,
      })(attempt === 3 ? "success" : "error");
    }
    for (const disposition of ["committed", "replayed"] as const) {
      hooks.begin({
        boundary: "transactional-step",
        operation: "save",
        workflow: "documents.import",
        phase: "durable",
      })("success", disposition);
    }
    end("success");
    end("error");
    for (let n = 0; n < 100; n++) {
      hooks.begin({
        boundary: "step",
        operation: `secret-${n}`,
        workflow: "documents.import",
        phase: "attempt",
      })("error");
    }
    const body = (await rt.exposition())!.body;
    assert.match(
      body,
      /zaytra_workflow_step_attempts_total\{workflow="documents.import",service="documents",step="save",outcome="error"\} 2/,
    );
    assert.match(body, /step="save",outcome="success"\} 1/);
    assert.match(
      body,
      /zaytra_workflow_active\{workflow="documents.import",service="documents"\} 0/,
    );
    assert.match(
      body,
      /zaytra_workflow_completed_total\{workflow="documents.import",service="documents",outcome="success"\} 1/,
    );
    // HELP and TYPE declare the replay counter, even when it has no samples.
    const samples = body
      .split("\n")
      .filter((line) => !line.startsWith("#"))
      .join("\n");
    assert.doesNotMatch(samples, /secret-|replayed|committed|zaytra_workflow_terminal_total/);
  } finally {
    rt.dispose();
  }
});

test("DI dependency facade keeps original receiver and does not count internal calls twice", async () => {
  const rt = runtime();
  const detach = configureProviderObservers((descriptor) => ({
    observers: [createDependencyAdapter(rt.metrics!, descriptor)],
  }));
  class Client {
    private value = {};
    async first() {
      return this.second();
    }
    async second() {
      return this.value;
    }
    async fail() {
      throw failure;
    }
  }
  const failure = new Error("provider credentials");
  const client = new Client();
  try {
    const provider = providerFactory({
      provide: Client,
      create: () => client,
      descriptor: { service: "reports", dependency: "provider-apps" },
      operations: ["first", "second", "fail"],
    }) as { useFactory: (...args: unknown[]) => Client };
    const facade = provider.useFactory(undefined);
    assert.equal(await facade.first(), await client.second());
    await assert.rejects(facade.fail(), (error) => error === failure);
    const body = (await rt.exposition())!.body;
    assert.match(body, /operation="first",outcome="success"\} 1/);
    assert.match(body, /operation="fail",outcome="error"\} 1/);
    assert.doesNotMatch(body, /operation="second"|credentials/);
  } finally {
    detach();
    rt.dispose();
  }
  const provider = providerFactory({
    provide: Client,
    create: () => client,
    descriptor: { service: "reports", dependency: "provider-apps" },
    operations: ["first"],
  }) as { useFactory: (...args: unknown[]) => Client };
  assert.equal(provider.useFactory(undefined), client);
});

test("collector failure, timeout, stale snapshot, recovery and stop", async () => {
  const rt = runtime();
  let mode = "success";
  let calls = 0;
  const collector = startBackgroundCollector({
    metrics: rt.metrics!,
    service: "shared",
    operation: "workflow_queues",
    intervalMs: 80,
    timeoutMs: 15,
    budget: new CollectorBudget(1),
    collect: async (signal) => {
      calls++;
      if (mode === "failure") {
        throw new Error("db credentials");
      }
      if (mode === "timeout") {
        await new Promise<void>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        );
      }
      return [
        {
          queue: "imports",
          depth: mode === "empty" ? 0 : 3,
          oldestAgeSeconds: mode === "empty" ? 0 : 10,
        },
      ];
    },
    publish: (snapshot) => publishQueueSnapshot(rt.metrics!, ["imports"], snapshot),
  });
  try {
    await delay(5);
    const timestamp = collector.lastSuccessTimestampSeconds();
    assert.ok(timestamp > 0);
    mode = "failure";
    await until(() => calls >= 2);
    await delay(5);
    assert.equal(collector.lastSuccessTimestampSeconds(), timestamp);
    mode = "timeout";
    await until(async () => (await rt.exposition())!.body.includes('error_code="timeout"}'));
    assert.equal(collector.lastSuccessTimestampSeconds(), timestamp);
    let body = (await rt.exposition())!.body;
    assert.match(body, /zaytra_workflow_queue_depth\{queue="imports"\} 3/);
    assert.match(body, /error_code="timeout"\} 1/);
    mode = "empty";
    await until(() => collector.lastSuccessTimestampSeconds() > timestamp);
    assert.ok(collector.lastSuccessTimestampSeconds() > timestamp);
    body = (await rt.exposition())!.body;
    assert.match(body, /zaytra_workflow_queue_depth\{queue="imports"\} 0/);
    assert.doesNotMatch(body, /credentials/);
    collector.stop();
    const count = calls;
    await delay(90);
    await collector.refresh();
    assert.equal(calls, count);
  } finally {
    collector.stop();
    rt.dispose();
  }
});

test("uncooperative collector retains budget after timeout, late result cannot overwrite recovery", async () => {
  const rt = runtime();
  const budget = new CollectorBudget(1);
  let release!: () => void;
  let calls = 0;
  let published = 0;
  const collector = startBackgroundCollector({
    metrics: rt.metrics!,
    service: "shared",
    operation: "blocked",
    intervalMs: 60,
    timeoutMs: 10,
    budget,
    collect: async () => {
      calls++;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return 1;
    },
    publish: () => {
      published++;
    },
  });
  try {
    await delay(140);
    assert.equal(calls, 1);
    assert.equal(published, 0);
    collector.stop();
    release();
    await delay(5);
    assert.equal(published, 0);
    const controller = new AbortController();
    const free = await budget.acquire(controller.signal);
    free();
  } finally {
    collector.stop();
    rt.dispose();
  }
});

test("queue projection is bounded, resets empty queues and rejects partial invalid snapshots", async () => {
  const rt = runtime();
  try {
    publishQueueSnapshot(
      rt.metrics!,
      ["one", "two"],
      [
        { queue: "one", depth: 4, oldestAgeSeconds: 20 },
        { queue: "secret", depth: 1, oldestAgeSeconds: 2 },
      ],
    );
    assert.throws(() =>
      publishQueueSnapshot(
        rt.metrics!,
        ["one", "two"],
        [
          { queue: "one", depth: 9, oldestAgeSeconds: 1 },
          { queue: "two", depth: NaN, oldestAgeSeconds: 0 },
        ],
      ),
    );
    const body = (await rt.exposition())!.body;
    assert.match(body, /queue="one"\} 4/);
    assert.match(body, /queue="two"\} 0/);
    assert.doesNotMatch(body, /secret/);
  } finally {
    rt.dispose();
  }
});

test("actual runStep retry/replay routes physical callbacks to the metrics adapter", async (t) => {
  const { DBOS } = await import("@dbos-inc/dbos-sdk");
  const { runStep } = await import("../../workflow-runtime/src/step/runStep.js");
  const { attachWorkflowObservers, runObservedWorkflow } =
    await import("../../workflow-runtime/src/lifecycle/WorkflowObservers.js");
  const rt = runtime();
  const observer = createWorkflowAdapter(rt.metrics!, [
    { service: "documents", workflow: "documents.import" },
  ]);
  observer.onDefinition!({ service: "documents", workflow: "documents.import", steps: ["fetch"] });
  const detach = attachWorkflowObservers({ observers: [observer] });
  let replay = false;
  t.mock.method(DBOS, "runStep", async (callback: () => Promise<unknown>) => {
    if (replay) {
      return { kind: "ok", data: 42 };
    }
    try {
      return await callback();
    } catch {
      return callback();
    }
  });
  let calls = 0;
  const callback = async () => {
    if (++calls === 1) {
      throw Object.assign(new Error("transient"), { retryable: true });
    }
    return 42;
  };
  try {
    for (let i = 0; i < 2; i++) {
      assert.equal(
        await runObservedWorkflow("documents.import", () =>
          runStep(
            callback,
            { methodName: "fetch", retry: { maxAttempts: 2, intervalSeconds: 0, backoffRate: 1 } },
            { workflowId: "secret-id" },
          ),
        ),
        42,
      );
      replay = true;
    }
    assert.equal(calls, 2);
    const samples = (await rt.metrics!.workflowStepAttempts.get()).values;
    assert.equal(samples.find((sample) => sample.labels.outcome === "error")?.value, 1);
    assert.equal(samples.find((sample) => sample.labels.outcome === "success")?.value, 1);
    assert.doesNotMatch((await rt.exposition())!.body, /secret-id/);
  } finally {
    detach();
    rt.dispose();
  }
});

test("step catalog uses decorator metadata, including inherited steps, without invoking getters", async () => {
  const { workflowStepNames } =
    await import("../../workflow-runtime/src/lifecycle/WorkflowDefinitions.js");
  const { WORKFLOW_STEP_METADATA_KEY } =
    await import("../../workflow-runtime/src/workflow/decorators.js");
  class Parent {
    inherited() {}
  }
  class Child extends Parent {
    named() {}
    get dangerous() {
      throw new Error("getter");
    }
  }
  Reflect.defineMetadata(WORKFLOW_STEP_METADATA_KEY, {}, Parent.prototype, "inherited");
  Reflect.defineMetadata(
    WORKFLOW_STEP_METADATA_KEY,
    { name: "static-step" },
    Child.prototype,
    "named",
  );
  assert.deepEqual(workflowStepNames(new Child()).sort(), ["inherited", "static-step"]);
});
