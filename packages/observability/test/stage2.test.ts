import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { parse } from "graphql";
import { register } from "prom-client";
import {
  createObservabilityRuntime,
  createHealthHandler,
  resolveOperation,
  createApolloAdapter,
  createFastifyAdapter,
  createBrokerAdapter,
  createJsonLogger,
  createNestJsonLogger,
  contextFromHeaders,
  observabilityContext,
  runWithObservabilityContext,
} from "../src/index.js";
import {
  ObservabilityConfigSchema,
  gatewayRuntimeConfig,
} from "../../service-config/src/observability.js";
import { createGatewayObservability } from "../../../infra/federation/gateway-observability.js";

const config = {
  enabled: true as const,
  metrics: { enabled: true as const },
  shutdown_timeout_ms: 1000,
};
const options = {
  config,
  roles: ["api", "worker", "api"] as const,
  version: "v1",
  commit: "abcdef",
};
const requestIds = ["0123456789abcdef", "fedcba9876543210"];
const traceparent = "00-0123456789abcdef0123456789abcdef-1234567890abcdef-01";

async function health(
  path: string,
  isReady: boolean,
  exposition?: () => Promise<any>,
  method = "GET",
) {
  let status = 0;
  let body: unknown;
  let headers: unknown;
  await createHealthHandler({ port: 0, isReady: () => isReady, exposition })(
    { url: path, method } as any,
    {
      writeHead(code: number, values: unknown) {
        status = code;
        headers = values;
        return this;
      },
      end(value: unknown) {
        body = value;
        return this;
      },
    } as any,
  );
  return { status, body, headers };
}

test("package import and no-config runtime have no registered metrics", async () => {
  assert.equal(register.getMetricsAsArray().length, 0);
  const runtime = createObservabilityRuntime({ ...options, config: undefined });
  runtime.init();
  runtime.init();
  runtime.setReady(true);
  assert.equal(runtime.metrics, undefined);
  assert.equal(await runtime.exposition(), undefined);
  assert.equal((await health("/live", false)).status, 204);
  assert.equal((await health("/ready", false)).status, 503);
  assert.equal((await health("/ready", true)).status, 204);
  assert.equal((await health("/metrics", true, () => runtime.exposition())).status, 404);
  assert.equal((await health("/anything", true)).status, 404);
  assert.equal((await health("/live", true, undefined, "POST")).status, 405);
  runtime.dispose();
  runtime.dispose();
});

test("process owner, repeated init and disposal across multiple roles", async () => {
  const runtime = createObservabilityRuntime(options);
  try {
    assert.equal(runtime.metrics, undefined);
    runtime.init();
    const metrics = runtime.metrics;
    runtime.init();
    assert.equal(runtime.metrics, metrics);
    const second = createObservabilityRuntime(options);
    assert.throws(() => second.init(), /process owner/);
    second.dispose();
    let text = (await runtime.exposition())!.body;
    assert.equal((text.match(/^zaytra_runtime_info\{/gm) ?? []).length, 2);
    assert.match(text, /zaytra_runtime_ready\{role="api"\} 0/);
    runtime.setReady(true);
    text = (await runtime.exposition())!.body;
    assert.match(text, /zaytra_runtime_ready\{role="worker"\} 1/);
    assert.match(text, /# TYPE zaytra_runtime_process_cpu_seconds_total counter/);
    assert.doesNotMatch(text, /\b(runtime|environment|container|pod|cluster)=/);
    assert.equal(
      text
        .split("\n")
        .filter(
          (line) => /\b(version|commit)=/.test(line) && !line.startsWith("zaytra_runtime_info"),
        ).length,
      0,
    );
    assert.equal((await health("/metrics?x=1", true, () => runtime.exposition())).status, 200);
    runtime.setReady(false);
    assert.match((await runtime.exposition())!.body, /zaytra_runtime_ready\{role="api"\} 0/);
  } finally {
    runtime.dispose();
  }
  assert.equal(await runtime.exposition(), undefined);
  assert.throws(() => runtime.init(), /disposed/);
  const replacement = createObservabilityRuntime(options);
  replacement.init();
  replacement.dispose();
});

test("optional configuration validates only enabled adapters and safe gateway ports", () => {
  assert.equal(ObservabilityConfigSchema.parse(undefined), undefined);
  assert.deepEqual(
    ObservabilityConfigSchema.parse({ enabled: false, metrics: { invalid: "ignored" } }),
    { enabled: false },
  );
  assert.equal(
    ObservabilityConfigSchema.safeParse({
      enabled: true,
      logging: { enabled: true, level: "invalid" },
    }).success,
    false,
  );
  for (const rate of [-1, 2, "", null, undefined]) {
    assert.equal(
      ObservabilityConfigSchema.safeParse({
        enabled: true,
        sentry: {
          enabled: true,
          dsn: "https://public@example.test/1",
          errors: { enabled: true, sample_rate: rate },
        },
      }).success,
      false,
    );
  }
  for (const rate of [0, 1, "0.25"]) {
    assert.equal(
      ObservabilityConfigSchema.safeParse({
        enabled: true,
        sentry: {
          enabled: true,
          dsn: "https://public@example.test/1",
          errors: { enabled: true, sample_rate: rate },
        },
      }).success,
      true,
    );
  }
  assert.equal(
    ObservabilityConfigSchema.safeParse({
      enabled: true,
      sentry: { enabled: true, dsn: "invalid-secret" },
    }).success,
    false,
  );
  assert.equal(gatewayRuntimeConfig({}).ports.admin, 4101);
  assert.throws(() => gatewayRuntimeConfig({ ZAYTRA_ADMIN_HEALTH_PORT: "NaN" }), /port/);
  assert.throws(
    () => gatewayRuntimeConfig({ ZAYTRA_OBSERVABILITY_ENABLED: "yes" }),
    /expected true or false/,
  );
});

test("operations are labelled by root schema field, not by client-chosen names", () => {
  assert.deepEqual(resolveOperation("Known", parse("query Known { ping }")), {
    operation: "Query.ping",
    type: "query",
  });
  assert.equal(resolveOperation(undefined, parse("{ ping }")).operation, "Query.ping");
  assert.equal(
    resolveOperation(undefined, parse("{ alias: ping __typename }")).operation,
    "Query.ping",
  );
  assert.equal(
    resolveOperation(undefined, parse("mutation { taskAddComment }")).operation,
    "Mutation.taskAddComment",
  );
  assert.equal(
    resolveOperation(
      undefined,
      parse("query { ...Root } fragment Root on Query { ... on Query { ping } }"),
    ).operation,
    "Query.ping",
  );
  assert.equal(
    resolveOperation(
      "Upload",
      parse(
        "mutation Upload { primary: fileCreate ...More } fragment More on Mutation { another: fileCreate }",
      ),
    ).operation,
    "Mutation.fileCreate",
  );
  assert.equal(
    resolveOperation(undefined, parse("mutation { first: fileCreate second: fileDelete }"))
      .operation,
    "Mutation.*",
  );
  assert.equal(resolveOperation(undefined, parse("{ ping other }")).operation, "Query.*");
  assert.equal(resolveOperation(undefined, parse("{ __typename }")).operation, "Query.__typename");
  assert.equal(resolveOperation("Missing", parse("query Known { ping }")).operation, "unknown");
  assert.equal(
    new Set(
      Array.from(
        { length: 1000 },
        (_, index) =>
          resolveOperation(`random${index}`, parse(`query random${index} { ping }`)).operation,
      ),
    ).size,
    1,
  );
});

test("Apollo success, failure and random operation names have bounded exposition", async () => {
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  try {
    const plugin = createApolloAdapter({
      metrics: runtime.metrics!,
      service: "documents",
      surface: "admin",
    });
    for (let index = 0; index < 100; index++) {
      const listener = await plugin.requestDidStart!({} as any);
      assert.ok(listener);
      const context = {
        request: { operationName: `Random${index}` },
        document: parse(`query Random${index} { ping }`),
        errors: index % 2 ? [{ extensions: { code: "UNTRUSTED_DYNAMIC_ERROR" } }] : undefined,
      };
      await listener.didResolveOperation?.(context as any);
      if (context.errors) {
        await listener.didEncounterErrors?.(context as any);
      }
      await listener.willSendResponse?.(context as any);
    }
    const text = (await runtime.exposition())!.body;
    assert.doesNotMatch(text, /Random\d|UNTRUSTED_DYNAMIC_ERROR/);
    assert.equal(
      text.split("\n").filter((line) => line.startsWith("zaytra_graphql_operations_total{")).length,
      2,
    );
    assert.ok(Buffer.byteLength(text) < 25000);
    assert.match(text, /operation="Query.ping",type="query",outcome="success"\} 50/);
    assert.match(text, /operation="Query.ping",type="query",outcome="system_error"\} 50/);
  } finally {
    runtime.dispose();
  }
});

test("Fastify hooks complete once on response or abort and release subscriptions", async () => {
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  const hooks = new Map<string, Function>();
  const server = {
    addHook(name: string, fn: Function) {
      assert.equal(hooks.has(name), false);
      hooks.set(name, fn);
    },
  };
  try {
    const plugin = createFastifyAdapter({
      metrics: runtime.metrics!,
      service: "documents",
      surface: "admin",
      routes: { "/graphql": "graphql" },
    });
    await plugin(server as any);
    await plugin(server as any);
    const request = {
      raw: new EventEmitter(),
      headers: { traceparent },
      routeOptions: { url: "/graphql" },
      method: "POST",
    };
    const reply = {
      raw: Object.assign(new EventEmitter(), { writableFinished: true }),
      statusCode: 200,
      header() {},
    };
    hooks.get("onRequest")!(request, reply, () => {
      assert.equal(observabilityContext().trace_id, traceparent.slice(3, 35));
      assert.ok(observabilityContext().request_id);
    });
    await hooks.get("onResponse")!(request);
    reply.raw.emit("close");
    const failed = { ...request, raw: Object.assign(new EventEmitter(), { aborted: true }) };
    hooks.get("onRequest")!(failed, reply, () => {});
    failed.raw.emit("aborted");
    await hooks.get("onResponse")!(failed);
    await hooks.get("onClose")!();
    const text = (await runtime.exposition())!.body;
    assert.match(
      text,
      /zaytra_http_server_active_requests\{service="documents",surface="admin"\} 0/,
    );
    assert.match(text, /outcome="success",status_class="2xx"\} 1/);
    assert.match(text, /outcome="cancelled",status_class="2xx"\} 1/);
    assert.equal(reply.raw.listenerCount("close"), 0);
  } finally {
    runtime.dispose();
  }
});

test("broker metrics count client boundary once and normalize unknown values", async () => {
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  try {
    const observer = createBrokerAdapter({
      metrics: runtime.metrics!,
      services: ["documents", "tickets"],
      hasOperation: (name) => name === "documents.read",
    });
    const start = {
      boundary: "broker.client" as const,
      service: "tickets",
      targetService: "documents",
      operation: "documents.read",
      startedAt: 100,
    };
    observer.onStart!(start);
    observer.onComplete!({ ...start, finishedAt: 150, outcome: "success" });
    observer.onStart!({ ...start, boundary: "broker.server" });
    observer.onComplete!({
      ...start,
      boundary: "broker.server",
      finishedAt: 150,
      outcome: "success",
    });
    const unknown = {
      ...start,
      service: "user-secret",
      targetService: "input-target",
      operation: "random-input",
    };
    observer.onStart!(unknown);
    observer.onComplete!({ ...unknown, finishedAt: 200, outcome: "error" });
    const text = (await runtime.exposition())!.body;
    assert.doesNotMatch(text, /user-secret|input-target|random-input/);
    assert.match(text, /operation="documents.read",outcome="success"\} 1/);
    assert.match(
      text,
      /zaytra_broker_active_requests\{source_service="tickets",target_service="documents"\} 0/,
    );
  } finally {
    runtime.dispose();
  }
});

test("JSON logger projects metadata, redacts messages/errors and preserves isolated contexts", async () => {
  const lines: string[] = [];
  const logger = createJsonLogger({
    environment: "preview-17",
    runtime: "core",
    service: "documents",
    version: "v1",
    destination: {
      write(line) {
        lines.push(line);
      },
    },
  });
  const nest = createNestJsonLogger(logger);
  await Promise.all(
    requestIds.map((request_id) =>
      runWithObservabilityContext({ request_id }, async () => {
        await Promise.resolve();
        nest.log(
          "Calling https://secret.test/token email=user@example.test token=secret-value",
          {
            params: { password: "params-secret" },
            context: { token: "context-secret" },
            error: new Error("error-secret"),
            duration_ms: 4,
            organization_id: "tenant-secret",
          },
          "Documents",
        );
      }),
    ),
  );
  assert.equal(observabilityContext().request_id, undefined);
  assert.equal(lines.length, 2);
  assert.doesNotMatch(
    lines.join(""),
    /params-secret|context-secret|error-secret|tenant-secret|secret-value|user@example/,
  );
  for (const line of lines) {
    const log = JSON.parse(line);
    for (const key of [
      "timestamp",
      "level",
      "message",
      "service",
      "environment",
      "runtime",
      "version",
      "request_id",
    ]) {
      assert.ok(key in log);
    }
    assert.equal(log.duration_ms, 4);
  }
  assert.deepEqual(lines.map((line) => JSON.parse(line).request_id).toSorted(), requestIds);
  assert.doesNotThrow(() =>
    createJsonLogger({
      environment: "prod",
      runtime: "core",
      service: "fixture",
      version: "v1",
      destination: {
        write() {
          throw new Error("sink unavailable");
        },
      },
    }).info({}, "Still running"),
  );
});

test("untrusted headers are bounded and trace carrier follows W3C", () => {
  const context = contextFromHeaders({
    "x-request-id": "email@example.test",
    traceparent: "00-" + "0".repeat(32) + "-" + "0".repeat(16) + "-00",
  });
  assert.match(context.request_id!, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.equal(context.traceparent, undefined);
  assert.equal(context.trace_id, undefined);
  assert.equal(context.span_id, undefined);
  const valid = contextFromHeaders({ "x-request-id": requestIds[0], traceparent });
  assert.equal(valid.request_id, requestIds[0]);
  assert.equal(valid.traceparent, traceparent);
  assert.equal(valid.trace_id, traceparent.slice(3, 35));
  assert.equal(valid.span_id, traceparent.slice(36, 52));
});

test("gateway no-config attaches only health lifecycle and does not initialize metrics", async () => {
  const previous = process.env.ZAYTRA_OBSERVABILITY_ENABLED;
  delete process.env.ZAYTRA_OBSERVABILITY_ENABLED;
  try {
    const gateway = createGatewayObservability({ surface: "admin" });
    assert.equal(gateway.plugin.onExecute, undefined);
    assert.equal(gateway.plugin.onRequest, undefined);
    assert.equal(gateway.logger, undefined);
    await gateway.dispose();
    await gateway.dispose();
  } finally {
    if (previous !== undefined) {
      process.env.ZAYTRA_OBSERVABILITY_ENABLED = previous;
    }
  }
});

test("real Fastify requests isolate correlation and never expose raw paths", async () => {
  const { default: fastify } = await import("fastify");
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  const app = fastify({ logger: false });
  try {
    await createFastifyAdapter({
      metrics: runtime.metrics!,
      service: "documents",
      surface: "admin",
      routes: { "/items/:id": "item" },
    })(app);
    app.get("/items/:id", async () => {
      await Promise.resolve();
      return { request_id: observabilityContext().request_id };
    });
    app.get("/fail", async () => {
      throw new Error("private-secret");
    });
    const results = await Promise.all(
      requestIds.map((request_id, index) =>
        app.inject({ url: `/items/private-${index}`, headers: { "x-request-id": request_id } }),
      ),
    );
    assert.deepEqual(
      results.map((response) => response.json().request_id),
      requestIds,
    );
    assert.equal((await app.inject({ url: "/fail" })).statusCode, 500);
    assert.equal(observabilityContext().request_id, undefined);
    const text = (await runtime.exposition())!.body;
    assert.doesNotMatch(text, /private-0|private-1|private-secret/);
    for (const id of requestIds) {
      assert.ok(!text.includes(id));
    }
    assert.match(
      text,
      /zaytra_http_server_active_requests\{service="documents",surface="admin"\} 0/,
    );
  } finally {
    await app.close();
    runtime.dispose();
  }
});

test("real Apollo execution reports success and failure without variables or documents", async () => {
  const { ApolloServer } = await import("@apollo/server");
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  const server = new ApolloServer({
    typeDefs: "type Query { ping: String!, fail: String }",
    resolvers: {
      Query: {
        ping: () => "ok",
        fail: () => {
          throw new Error("private-apollo-secret");
        },
      },
    },
    plugins: [
      createApolloAdapter({ metrics: runtime.metrics!, service: "documents", surface: "admin" }),
    ],
  });
  try {
    const success = await server.executeOperation({ query: "query UserName { ping }" });
    const failure = await server.executeOperation({ query: "query FakeName { fail }" });
    assert.equal(success.body.kind, "single");
    assert.equal(failure.body.kind, "single");
    const text = (await runtime.exposition())!.body;
    assert.doesNotMatch(text, /UserName|FakeName|private-apollo-secret/);
    assert.match(text, /operation="Query.ping",type="query",outcome="success"\} 1/);
    assert.match(text, /operation="Query.fail",type="query",outcome="system_error"\} 1/);
  } finally {
    await server.stop();
    runtime.dispose();
  }
});

test("multiple services share adapters and nested broker calls propagate correlation", async () => {
  await import("reflect-metadata");
  const { ActionRegistry } = await import("../../service-runtime/src/broker/ActionRegistry.js");
  const { ServiceBroker } = await import("../../service-runtime/src/broker/ServiceBroker.js");
  const {
    configureBrokerCorrelationSource,
    currentBrokerCorrelationId,
    currentBrokerTransportContext,
  } = await import("../../service-runtime/src/broker/BrokerInvocationContext.js");
  const runtime = createObservabilityRuntime(options);
  runtime.init();
  const registry = new ActionRegistry();
  const observer = createBrokerAdapter({
    metrics: runtime.metrics!,
    services: ["tickets", "documents"],
    hasOperation: (name) => registry.has(name),
  });
  const extensions = { client: { observers: [observer, observer] } };
  const tickets = new ServiceBroker(registry, { serviceName: "tickets", extensions });
  const documents = new ServiceBroker(registry, { serviceName: "documents", extensions });
  const release = configureBrokerCorrelationSource(() => ({
    correlationId: observabilityContext().request_id,
    transportContext: { traceparent: observabilityContext().traceparent },
  }));
  try {
    tickets.register("nested", () => documents.call("documents.read"));
    documents.register("read", () => ({
      request: currentBrokerCorrelationId(),
      trace: currentBrokerTransportContext()?.traceparent,
    }));
    const context = contextFromHeaders({ "x-request-id": requestIds[0], traceparent });
    const result = await runWithObservabilityContext(context, () => tickets.call("tickets.nested"));
    assert.deepEqual(result, { request: requestIds[0], trace: traceparent });
    const text = (await runtime.exposition())!.body;
    assert.equal(
      text.split("\n").filter((line) => line.startsWith("zaytra_broker_requests_total{")).length,
      2,
    );
    assert.ok(!text.includes(requestIds[0]!));
    assert.ok(!text.includes(traceparent));
  } finally {
    release();
    await tickets.onModuleDestroy();
    await documents.onModuleDestroy();
    runtime.dispose();
  }
  assert.equal(currentBrokerCorrelationId(), undefined);
});
