import {
  buildIdempotencyKey,
  InvalidTimeWindowIdempotencyContextError,
  type TimeWindowIdempotencyContext,
} from "./index.js";

const baseContext = {
  source: "time-window",
  organizationId: "org-1",
  resourceId: "document-1",
  operation: "documentUpdate",
  content: { title: "Same title" },
  windowMs: 5_000,
} satisfies Omit<TimeWindowIdempotencyContext, "requestTimestamp">;

describe("time-window idempotency", () => {
  it("reuses a key for equal content in the same time window", () => {
    const first = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      requestTimestamp: 10_001,
    });
    const repeated = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      requestTimestamp: 14_999,
    });

    expect(repeated).toBe(first);
  });

  it("creates a new key in the next time window", () => {
    const first = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      requestTimestamp: 14_999,
    });
    const later = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      requestTimestamp: 15_000,
    });

    expect(later).not.toBe(first);
  });

  it("does not collapse different content", () => {
    const first = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      requestTimestamp: 10_001,
    });
    const changed = buildIdempotencyKey("documents.documentUpdate", {
      ...baseContext,
      content: { title: "Different title" },
      requestTimestamp: 10_001,
    });

    expect(changed).not.toBe(first);
  });

  it("reports an invalid request timestamp explicitly", () => {
    expect(() =>
      buildIdempotencyKey("documents.documentUpdate", {
        ...baseContext,
        requestTimestamp: Number.NaN,
      }),
    ).toThrow(
      new InvalidTimeWindowIdempotencyContextError(
        "requestTimestamp must be a non-negative safe integer Unix timestamp in milliseconds",
      ),
    );
  });
});

it("SC-m0d2 SC-m0r1 scopes account keys to the instance, caller, actor, operation and slug", () => {
  const create = {
    source: "time-window",
    instanceId: "east",
    actorId: "one",
    callerService: "iam",
    resourceId: "first",
    operation: "organizationCreate",
    content: { name: "first", displayName: "First" },
    requestTimestamp: 10_100,
    windowMs: 5000,
  } as const;
  const key = (change: Partial<TimeWindowIdempotencyContext> = {}) =>
    buildIdempotencyKey("iam.organizationCreate", { ...create, ...change });
  expect(key()).toBe(key({ requestTimestamp: 10_200 }));
  for (const change of [
    { instanceId: "west" },
    { actorId: "two" },
    { callerService: "other" },
    { resourceId: "other" },
    { organizationId: "one" },
    { projectId: "one" },
    { operation: "other" },
    { content: { name: "first", displayName: "Different" } },
  ]) {
    expect(key(change)).not.toBe(key());
  }
});

it("SC-m0d2 isolates client keys and content at instance scope before tenant selection", () => {
  for (const request of [
    { source: "content", resourceId: "subject", operation: "edit", content: { name: "same" } },
    { source: "client", apiKeyId: "api", clientKey: "key" },
  ] as const) {
    const command = { ...request, instanceId: "east", actorId: "subject", callerService: "iam" };
    const key = buildIdempotencyKey("iam.edit", command);
    for (const changed of [
      { instanceId: "west" },
      { actorId: "other" },
      { callerService: "other" },
      { organizationId: "subject" },
    ]) {
      expect(buildIdempotencyKey("iam.edit", { ...command, ...changed })).not.toBe(key);
    }
  }
});
