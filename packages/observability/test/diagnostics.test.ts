import assert from "node:assert/strict";
import { test } from "node:test";
import { Writable } from "node:stream";
import {
  createJsonLogger,
  createNestJsonLogger,
  contextFromHeaders,
  runWithObservabilityContext,
  createExecutionErrorLogger,
  combineErrorReporters,
} from "../src/index.js";
import { createSentryPolicy, maskCredentialText } from "../src/sentry-policy.js";

function capture(detail?: "redacted" | "diagnostic", level = "debug") {
  const lines: Record<string, any>[] = [];
  const destination = new Writable({
    write(chunk, _encoding, done) {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        lines.push(JSON.parse(line));
      }
      done();
    },
  });
  const logger = createJsonLogger({
    environment: "test",
    service: "documents",
    runtime: "core",
    version: "1",
    level,
    detail,
    destination,
  });
  return { logger, lines };
}

function failure() {
  const cause = new Error("connection refused to db:5432");
  return Object.assign(new Error("Document import failed", { cause }), {
    code: "E_IMPORT",
    statusCode: 502,
    response: { status: 502, apiKey: "ak_live_123" },
  });
}

test("redacted mode keeps code locations after the single projection", () => {
  const { logger, lines } = capture("redacted");
  logger.error({ error: failure(), bucket: "tenant-bucket" }, "Import failed for tenant x");
  const [line] = lines;
  assert.equal(line!.message, "Runtime event");
  assert.equal(line!.error.message, "Operation failed");
  assert.match(line!.error.stack, /at diagnostics\.test\.ts:\d+:\d+/);
  assert.equal(line!.bucket, undefined);
  assert.doesNotMatch(JSON.stringify(lines), /tenant|5432|ak_live/);
});

test("diagnostic mode keeps messages, fields, causes and masks credentials", () => {
  const { logger, lines } = capture("diagnostic");
  logger.error(
    {
      error: failure(),
      bucket: "documents-media",
      password: "hunter2",
      headers: { authorization: "Bearer abc.def.ghi", "x-trace": "1" },
      url: "postgres://user:pa55@db:5432/app",
    },
    "Import failed with Bearer abcdefghijkl",
  );
  const [line] = lines;
  assert.equal(line!.message, "Import failed with Bearer [REDACTED]");
  assert.equal(line!.bucket, "documents-media");
  assert.equal(line!.password, "[REDACTED]");
  assert.equal(line!.headers.authorization, "[REDACTED]");
  assert.equal(line!.headers["x-trace"], "1");
  assert.equal(line!.url, "postgres://[REDACTED]@db:5432/app");
  assert.equal(line!.error.message, "Document import failed");
  assert.equal(line!.error.code, "E_IMPORT");
  assert.equal(line!.error.status_code, 502);
  assert.equal(line!.error.details.response.apiKey, "[REDACTED]");
  assert.equal(line!.error.cause.message, "connection refused to db:5432");
  assert.match(line!.error.stack, /Document import failed\n\s+at /);
  assert.doesNotMatch(JSON.stringify(lines), /hunter2|abc\.def|pa55|ak_live/);
});

test("SC-8qsb diagnostic logs and Sentry exclude realm proofs from URLs, requests and provider failures", () => {
  const { logger, lines } = capture("diagnostic");
  const ticket = "synthetic-ticket-not-for-logs";
  const code = "synthetic-authorization-code";
  const otp = "301927";
  const reset = "https://iam.example.test/auth/platform/reset-password/" + ticket;
  const message = `${reset}?ticket=${ticket}&code=${code}&otp=${otp} refresh_token=${ticket}`;
  logger.error(
    {
      error: new Error(message),
      req: { method: "GET", url: reset + "?token=" + ticket },
      body: { ticket, otp, code, code_verifier: ticket, newPassword: ticket },
      sms: { code: otp },
      result: { code: "INVALID_AUTHORIZATION" },
    },
    "Invalid login link",
  );
  const policy = createSentryPolicy(
    { environment: "stage", release: "1", runtime: "core", service: "iam", detail: "diagnostic" },
    true,
  );
  const event = policy.beforeSend(
    {
      fingerprint: [message],
      exception: { values: [{ value: message }] },
    },
    { originalException: new Error(message) },
  );
  const trace = policy.beforeSendTransaction({
    type: "transaction",
    transaction: message,
    spans: [{ description: message, data: { otp, code } }],
  } as Parameters<typeof policy.beforeSendTransaction>[0]);
  assert.ok(event);
  assert.equal(lines[0]!.result.code, "INVALID_AUTHORIZATION");
  assert.equal(
    lines[0]!.req.url,
    "https://iam.example.test/auth/platform/reset-password/[REDACTED]",
  );
  const serialized = JSON.stringify([lines, event, trace]);
  for (const proof of [ticket, code, otp]) {
    assert.equal(serialized.includes(proof), false);
  }
});

test("SC-8qsb masks nested credentials in encoded navigation URLs, exceptions and fingerprints", () => {
  const value = "synthetic-credential-for-redaction";
  const urls = [
    "callbackURL=https%3A%2F%2Fexample.test%2Freturn%3Ftoken%3D" + value + "%26lang%3Den",
    "return_to=%2Freset-password%2Fpart%2D" + value + "%3Fsession_token%3D" + value + "%23section",
    "return_to=%2Fpage%3fcodeVerifier%3d" + value + "%26code-verifier%3d" + value + "#safe",
    "current_password=" + value + "&new_password=" + value + ";sessionToken=" + value,
    ...["%3B", "%20", "%22", "%27"].map((separator) => "nested" + separator + "CSRF%3D" + value),
  ];
  for (const url of urls) {
    const masked = maskCredentialText(url);
    assert.ok(masked.includes("[REDACTED]"));
    assert.equal(masked.includes(value), false);
  }
  assert.ok(maskCredentialText(urls[0]!).endsWith("%26lang%3Den"));
  assert.ok(maskCredentialText(urls[1]!).endsWith("%23section"));
  assert.ok(maskCredentialText(urls[2]!).endsWith("#safe"));
  const message = urls.join(" ");
  const { logger, lines } = capture("diagnostic");
  logger.error(
    {
      error: Object.assign(new Error(message), { code: 671923 }),
      nested: { CODE: "671923", Code: 671923, csrf: value, csrfToken: value },
      req: { method: "GET", url: "/account#" + value, routeOptions: { url: "/account#" + value } },
      status: { code: 403 },
      symbolic: { code: "AUTHENTICATION_REQUIRED" },
    },
    message,
  );
  assert.equal(lines[0]!.error.code, "[REDACTED]");
  assert.equal(lines[0]!.req.url, "/account");
  assert.equal(lines[0]!.req.route, "/account");
  assert.equal(lines[0]!.status.code, 403);
  assert.equal(lines[0]!.symbolic.code, "AUTHENTICATION_REQUIRED");
  const policy = createSentryPolicy(
    { environment: "stage", release: "1", runtime: "core", service: "iam", detail: "diagnostic" },
    true,
  );
  const event = policy.beforeSend(
    { fingerprint: urls, exception: { values: [{ value: message }] } },
    { originalException: new Error(message) },
  );
  assert.ok(event);
  const result = JSON.stringify([lines, event]);
  assert.equal(result.includes(value), false);
  assert.equal(result.includes("671923"), false);
});

test("diagnostic mode summarizes HTTP objects and survives cycles", () => {
  const { logger, lines } = capture("diagnostic");
  const cyclic: Record<string, unknown> = { name: "node" };
  cyclic.self = cyclic;
  logger.warn(
    {
      req: { method: "POST", url: "/graphql?token=x", routeOptions: { url: "/graphql" } },
      cyclic,
    },
    "slow",
  );
  assert.deepEqual(lines[0]!.req, { method: "POST", url: "/graphql", route: "/graphql" });
  assert.equal(lines[0]!.cyclic.self, "[Circular]");
});

test("Nest adapter keeps object-first fields, stack strings and context", () => {
  const { logger, lines } = capture("diagnostic");
  const nest = createNestJsonLogger(logger);
  nest.error({ error: failure(), bucket: "b1" }, "Scheduler tick failed", "DispatchScheduler");
  nest.error("Bootstrap failed", "Error: boom\n    at main (main.ts:1:1)", "Bootstrap");
  nest.warn("Retrying", { attempt: 2 }, "EventMechanismRetry");
  nest.error(new Error("plain"));
  assert.equal(lines[0]!.message, "Scheduler tick failed");
  assert.equal(lines[0]!.context, "DispatchScheduler");
  assert.equal(lines[0]!.bucket, "b1");
  assert.equal(lines[0]!.error.message, "Document import failed");
  assert.equal(lines[1]!.message, "Bootstrap failed");
  assert.equal(lines[1]!.context, "Bootstrap");
  assert.match(lines[1]!.error.stack, /at main \(main\.ts:1:1\)/);
  assert.equal(lines[2]!.attempt, 2);
  assert.equal(lines[2]!.context, "EventMechanismRetry");
  assert.equal(lines[3]!.message, "plain");
  assert.equal(lines[3]!.error.message, "plain");
});

test("Nest adapter in redacted mode keeps context and stack locations", () => {
  const { logger, lines } = capture("redacted");
  createNestJsonLogger(logger).error({ error: failure() }, "Tick failed", "DispatchScheduler");
  assert.equal(lines[0]!.context, "DispatchScheduler");
  assert.match(lines[0]!.error.stack, /diagnostics\.test\.ts/);
});

test("e2e test title is decoded from the header and logged only in diagnostic mode", () => {
  const title = "tasks › comments › adds a comment";
  const context = contextFromHeaders({
    "x-zaytra-e2e-test": encodeURIComponent(title),
    "x-request-id": "6f1c1d2e-8a4b-4c3d-9e2f-1a2b3c4d5e6f",
  });
  assert.equal(context.e2e_test, title);
  assert.equal(contextFromHeaders({ "x-zaytra-e2e-test": "%E0%A4%A" }).e2e_test, undefined);
  assert.equal(
    contextFromHeaders({ "x-zaytra-e2e-test": encodeURIComponent("a\nb") }).e2e_test,
    undefined,
  );
  const diagnostic = capture("diagnostic");
  const redacted = capture("redacted");
  runWithObservabilityContext(context, () => {
    diagnostic.logger.info("HTTP request completed");
    redacted.logger.info("HTTP request completed");
  });
  assert.equal(diagnostic.lines[0]!.e2e_test, title);
  assert.equal(diagnostic.lines[0]!.request_id, context.request_id);
  assert.equal(redacted.lines[0]!.e2e_test, undefined);
  assert.equal(redacted.lines[0]!.request_id, context.request_id);
});

test("execution error logger logs the exception with level by kind and boundary", () => {
  const { logger, lines } = capture("diagnostic");
  const report = combineErrorReporters(() => {
    throw new Error("sentry down");
  }, createExecutionErrorLogger(logger))!;
  const event = {
    boundary: "broker.client" as const,
    operation: "documents.read",
    startedAt: 1,
    finishedAt: 5,
    outcome: "error" as const,
    execution: {},
  };
  report(failure(), { ...event, errorClassification: { kind: "system", code: "INTERNAL_ERROR" } });
  report(failure(), {
    ...event,
    boundary: "step",
    attempt: 1,
    errorClassification: { kind: "system", code: "INTERNAL_ERROR" },
  });
  const forbidden = Object.assign(new Error("denied"), { extensions: { code: "FORBIDDEN" } });
  report(forbidden, { ...event, errorClassification: { kind: "expected", code: "FORBIDDEN" } });
  assert.deepEqual(
    lines.map((line) => [line.level, line.message]),
    [
      ["error", "Operation failed"],
      ["warn", "Step attempt failed"],
      ["warn", "Operation failed"],
    ],
  );
  assert.equal(lines[0]!.error.message, "Document import failed");
  assert.equal(lines[0]!.duration_ms, 4);
});

test("Sentry policy keeps messages and frames only in diagnostic mode", () => {
  const identity = { environment: "stage", release: "1", runtime: "core", service: "documents" };
  const event = {
    event_id: "a".repeat(32),
    tags: { e2e_test: "tasks › adds comment" },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "Cannot read x of undefined (Bearer abcdefghijkl)",
          stacktrace: {
            frames: [{ filename: "/app/services/documents/dist/x.js", function: "f", lineno: 3 }],
          },
        },
      ],
    },
  };
  const redacted = createSentryPolicy(identity, true).beforeSend(structuredClone(event) as any, {
    originalException: new TypeError("x"),
  });
  assert.equal(redacted!.exception!.values![0]!.value, "Unexpected application error");
  assert.equal(redacted!.exception!.values![0]!.stacktrace!.frames![0]!.filename, "dependency");
  assert.equal(redacted!.tags!.e2e_test, undefined);
  const diagnostic = createSentryPolicy({ ...identity, detail: "diagnostic" }, true).beforeSend(
    structuredClone(event) as any,
    { originalException: new TypeError("x") },
  );
  const exception = diagnostic!.exception!.values![0]!;
  assert.equal(exception.type, "TypeError");
  assert.equal(exception.value, "Cannot read x of undefined (Bearer [REDACTED])");
  assert.equal(exception.stacktrace!.frames![0]!.filename, "/app/services/documents/dist/x.js");
  assert.equal(exception.stacktrace!.frames![0]!.function, "f");
  assert.equal(diagnostic!.tags!.e2e_test, "tasks › adds comment");
});

test("expected errors are dropped by default and sent as warnings when enabled", () => {
  const identity = { environment: "stage", release: "1", runtime: "core", service: "documents" };
  const forbidden = () => Object.assign(new Error("denied"), { extensions: { code: "FORBIDDEN" } });
  const event = { exception: { values: [{}] } } as any;
  assert.equal(
    createSentryPolicy(identity, true).beforeSend(structuredClone(event), {
      originalException: forbidden(),
    }),
    null,
  );
  const sent = createSentryPolicy({ ...identity, captureExpectedErrors: true }, true).beforeSend(
    structuredClone(event),
    { originalException: forbidden() },
  );
  assert.equal(sent!.level, "warning");
});
