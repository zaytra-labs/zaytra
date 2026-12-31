import assert from "node:assert/strict";
import { test } from "node:test";
import { GraphQLError } from "graphql";
import { initializeBackendSentry } from "../src/sentry.js";
import { createSentryPolicy, isExpectedError } from "../src/sentry-policy.js";
import { ExecutionObservers } from "../../workflow-runtime/src/lifecycle/ExecutionObservers.js";
import {
  attachWorkflowObservers,
  runObservedWorkflow,
  workflowMetadata,
} from "../../workflow-runtime/src/lifecycle/WorkflowObservers.js";
import { runWithObservabilityContext } from "../src/context.js";
import { createFastifyAdapter, createApolloAdapter } from "../src/adapters.js";
import Fastify from "fastify";
import { ApolloServer } from "@apollo/server";

const identity = {
  environment: "preview-custom",
  release: "abcdef1234",
  runtime: "api",
  service: "documents",
};
const base = { ...identity, dsn: "https://public@example.invalid/1", shutdownTimeoutMs: 50 };
const events = (envelopes: unknown[]) =>
  (envelopes as any[]).flatMap((envelope) =>
    envelope[1]
      .filter((item: any) => ["event", "transaction"].includes(item[0].type))
      .map((item: any) => item[1]),
  );

test("classification and envelope redaction run before export at sampling 1", () => {
  for (const code of ["NOT_FOUND", "FORBIDDEN", "BAD_USER_INPUT", "TOO_MANY_REQUESTS"]) {
    assert.ok(isExpectedError(new GraphQLError("secret", { extensions: { code } })));
  }
  const policy = createSentryPolicy({ ...identity, dsn: "secret" } as any, true);
  const error = new Error("secret user@example.com");
  const raw: any = {
    message: "secret",
    request: { headers: { authorization: "secret" }, data: "secret" },
    user: { email: "secret" },
    extra: { payload: "secret" },
    breadcrumbs: [{ message: "secret" }],
    tags: { email: "secret" },
    contexts: {
      correlation: { request_id: "11111111-1111-1111-1111-111111111111", token: "secret" },
      custom: { secret: "secret" },
    },
    exception: {
      values: [
        {
          value: "secret",
          type: "secret",
          stacktrace: {
            frames: [{ filename: "https://secret/secret.js?secret", vars: { secret: "secret" } }],
          },
        },
      ],
    },
  };
  const clean = policy.beforeSend(raw, { originalException: error });
  assert.ok(clean);
  assert.ok(!JSON.stringify(clean).includes("secret"));
  assert.equal(clean.contexts?.correlation?.request_id, raw.contexts.correlation.request_id);
  assert.equal(
    policy.beforeSend(raw, {
      originalException: new GraphQLError("wrapper", { originalError: error }),
    }),
    null,
  );
  const transaction = policy.beforeSendTransaction({
    ...raw,
    type: "transaction",
    transaction: "secret",
    spans: [{ description: "secret", data: { sql: "secret" } }],
  });
  assert.ok(!JSON.stringify(transaction).includes("secret"));
});

test("real SDK transport receives errors and transactions independently, once per error", async () => {
  for (const sampleRate of [0, 1]) {
    for (const tracesSampleRate of [0, 1]) {
      const envelopes: unknown[] = [];
      const sentry = await initializeBackendSentry({
        ...base,
        sampleRate,
        tracesSampleRate,
        transport: () => ({
          send: async (envelope) => {
            envelopes.push(envelope);
            return { statusCode: 200 };
          },
          flush: async () => true,
        }),
      });
      try {
        const error = new Error("secret");
        runWithObservabilityContext({ request_id: "11111111-1111-1111-1111-111111111111" }, () => {
          sentry.capture(error, "documents", "document.read");
          sentry.capture(new GraphQLError("secret", { originalError: error }), "documents");
          sentry.capture(
            new GraphQLError("secret", { extensions: { code: "NOT_FOUND" } }),
            "documents",
          );
          sentry.span("document.read")();
        });
      } finally {
        await sentry.dispose();
      }
      const received = events(envelopes);
      assert.equal(received.filter((event) => event.type !== "transaction").length, sampleRate);
      assert.equal(
        received.filter((event) => event.type === "transaction").length,
        tracesSampleRate,
      );
      assert.ok(!JSON.stringify(envelopes).includes("secret"));
      for (const event of received) {
        assert.equal(event.release, identity.release);
        assert.equal(event.environment, identity.environment);
      }
    }
  }
});

test("Fastify and Apollo own capture without changing responses", async () => {
  const envelopes: unknown[] = [];
  const sentry = await initializeBackendSentry({
    ...base,
    sampleRate: 1,
    tracesSampleRate: 1,
    transport: () => ({
      send: async (envelope) => {
        envelopes.push(envelope);
        return {};
      },
      flush: async () => true,
    }),
  });
  const app = Fastify();
  await createFastifyAdapter({
    service: "documents",
    surface: "admin",
    sentry,
    routes: { "/failure": "failure" },
  })(app);
  app.get("/failure", async () => {
    throw new Error("secret");
  });
  const server = new ApolloServer({
    typeDefs: "type Query { failure: String }",
    resolvers: {
      Query: {
        failure() {
          throw new Error("secret");
        },
      },
    },
    plugins: [createApolloAdapter({ service: "documents", surface: "admin", sentry })],
  });
  try {
    assert.equal((await app.inject({ url: "/failure" })).statusCode, 500);
    const response = await server.executeOperation({ query: "{ failure }" });
    assert.equal(response.body.kind, "single");
    if (response.body.kind === "single") {
      assert.equal(response.body.singleResult.errors?.length, 1);
    }
  } finally {
    await app.close();
    await server.stop();
    await sentry.dispose();
  }
  assert.equal(events(envelopes).filter((event) => event.type !== "transaction").length, 2);
  assert.ok(!JSON.stringify(envelopes).includes("secret"));
});

test("recoverable workflow attempts are not captured; escaped failure is captured once", async () => {
  const envelopes: unknown[] = [];
  const sentry = await initializeBackendSentry({
    ...base,
    isWorkflowActive: () => Boolean(workflowMetadata().workflow),
    sampleRate: 1,
    tracesSampleRate: 0,
    transport: () => ({
      send: async (envelope) => {
        envelopes.push(envelope);
        return {};
      },
      flush: async () => true,
    }),
  });
  const detach = attachWorkflowObservers(sentry.execution("workflow"));
  const broker = new ExecutionObservers(sentry.execution("documents"));
  const error = new Error("secret");
  try {
    await runObservedWorkflow("documents.import", async () => {
      await assert.rejects(
        broker.run({ boundary: "broker.client", operation: "documents.read" }, async () => {
          throw error;
        }),
      );
    });
    assert.equal(events(envelopes).length, 0);
    await assert.rejects(
      runObservedWorkflow("documents.import", () =>
        broker.run({ boundary: "broker.client", operation: "documents.read" }, async () => {
          throw error;
        }),
      ),
      (actual) => actual === error,
    );
    // A replay notification is not a second execution of the workflow body.
    await assert.rejects(
      broker.run(
        { boundary: "workflow", operation: "documents.import", phase: "durable" },
        async () => {
          throw new Error("replayed secret");
        },
      ),
    );
  } finally {
    detach();
    await sentry.dispose();
  }
  assert.equal(events(envelopes).length, 1);
  assert.ok(!JSON.stringify(envelopes).includes("secret"));
});

test("rejecting/hanging transport preserves results and bounded disposal", async () => {
  for (const hanging of [false, true]) {
    const before = process.listenerCount("uncaughtExceptionMonitor");
    const sentry = await initializeBackendSentry({
      ...base,
      sampleRate: 1,
      tracesSampleRate: 1,
      transport: () => ({
        send: () => (hanging ? new Promise(() => {}) : Promise.reject(new Error("offline"))),
        flush: () => (hanging ? new Promise(() => {}) : Promise.reject(new Error("offline"))),
      }),
    });
    const execution = new ExecutionObservers(sentry.execution("documents"));
    assert.equal(
      await execution.run({ boundary: "broker.client", operation: "read" }, async () => 42),
      42,
    );
    const error = new Error("original");
    await assert.rejects(
      execution.run({ boundary: "broker.client", operation: "read" }, async () => {
        throw error;
      }),
      (actual) => actual === error,
    );
    const start = performance.now();
    await sentry.dispose();
    await sentry.dispose();
    assert.ok(performance.now() - start < 1000);
    assert.equal(process.listenerCount("uncaughtExceptionMonitor"), before);
  }
});
