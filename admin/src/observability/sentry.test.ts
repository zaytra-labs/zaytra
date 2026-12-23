import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => sdk);
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ADMIN_RUNTIME_CONFIG_ELEMENT_ID } from "../runtime-config/types";
const config = {
  dsn: "https://public@example.invalid/1",
  environment: "review-123",
  release: "abcdef",
  sampleRate: 1,
  tracesSampleRate: 0,
  detail: "redacted" as const,
  captureExpectedErrors: false,
};
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("Next.js Sentry boundaries", () => {
  it("no config leaves SDK and framework hooks inactive", async () => {
    const adapter = await import("./sentry");
    await adapter.initializeAdminSentry(undefined, "browser", "/graphql");
    adapter.captureAdminError(new Error("secret"));
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });
  it.each(["browser", "node"] as const)(
    "%s applies the same policy and initializes once",
    async (runtime) => {
      const adapter = await import("./sentry");
      await adapter.initializeAdminSentry(config, runtime, "/graphql");
      await adapter.initializeAdminSentry(config, runtime, "/graphql");
      expect(sdk.init).toHaveBeenCalledTimes(1);
      const options = sdk.init.mock.calls[0][0];
      expect(options.sampleRate).toBe(1);
      expect(options.tracesSampleRate).toBe(0);
      expect(options.replaysSessionSampleRate).toBe(0);
      expect(options.replaysOnErrorSampleRate).toBe(0);
      const error = new Error("secret");
      const event = options.beforeSend(
        {
          message: "secret",
          request: { data: "secret" },
          user: { email: "secret" },
          breadcrumbs: [{ message: "secret" }],
        },
        { originalException: error },
      );
      expect(JSON.stringify(event)).not.toContain("secret");
      expect(event.tags.runtime).toBe(runtime);
      expect(event.environment).toBe("review-123");
      expect(event.release).toBe("abcdef");
      expect(options.beforeSend({}, { originalException: error })).toBeNull();
      const transaction = options.beforeSendTransaction({
        transaction: "/workspace/user@example.com",
        spans: [{ data: { payload: "secret" } }],
      });
      expect(JSON.stringify(transaction)).not.toContain("secret");
      expect(transaction.transaction).toBe("application");
    },
  );
  it("React capture remains fail-open when SDK throws", async () => {
    const adapter = await import("./sentry");
    await adapter.initializeAdminSentry(config, "browser", "/graphql");
    sdk.captureException.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    expect(() => adapter.captureAdminError(new Error("original"), "react.render")).not.toThrow();
  });
  it("node register reads Sentry from zaytra.yml and rejects invalid configuration", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zaytra-admin-sentry-"));
    const file = join(dir, "zaytra.yml");
    writeFileSync(file, configYaml("sample_rate: 2"));
    vi.stubEnv("CONFIG_FILE", file);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("ADMIN_AUTH_CLIENT_SECRET", "test-secret".repeat(4));
    vi.stubEnv(
      "ADMIN_AUTH_COOKIE_KEYS",
      JSON.stringify({ test: Buffer.alloc(32, 1).toString("base64") }),
    );
    vi.stubEnv("ADMIN_AUTH_ACTIVE_COOKIE_KID", "test");
    const instrumentation = await import("../instrumentation");
    await expect(instrumentation.register()).rejects.toThrow("Invalid observability configuration");
    expect(sdk.init).not.toHaveBeenCalled();

    vi.resetModules();
    writeFileSync(file, configYaml("sample_rate: 0.25"));
    vi.stubEnv("ZAYTRA_VERSION", "1.2.3");
    await (await import("../instrumentation")).register();
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init.mock.calls[0][0]).toMatchObject({
      dsn: config.dsn,
      environment: "staging",
      release: "1.2.3",
      sampleRate: 0.25,
      tracesSampleRate: 0,
      tracePropagationTargets: [/^\//, "/api/graphql"],
    });
  });
  it("browser instrumentation reads the runtime config rendered by the root layout", async () => {
    vi.stubGlobal("document", {
      getElementById: (id: string) =>
        id === ADMIN_RUNTIME_CONFIG_ELEMENT_ID
          ? {
              textContent: JSON.stringify({
                graphql: { endpoint: "/graphql" },
                sentry: { ...config, sampleRate: 0, tracesSampleRate: 1 },
              }),
            }
          : null,
    });
    await import("../instrumentation-client");
    await vi.waitFor(() => expect(sdk.init).toHaveBeenCalledTimes(1));
    expect(sdk.init.mock.calls[0][0]).toMatchObject({ sampleRate: 0, tracesSampleRate: 1 });
    vi.unstubAllGlobals();
  });
});

function configYaml(sampleRate: string) {
  return `
global: { environment: staging, log_level: info, runtime: monolith, instance: local }
observability:
  enabled: true
  sentry:
    enabled: true
    dsn: ${config.dsn}
    errors: { enabled: true, ${sampleRate} }
admin:
  public_base_url: "https://admin.example.test"
  auth:
    client_id: zaytra-admin
    resource: "urn:zaytra:admin"
    issuer: "https://login.example.test/auth/platform"
    internal_url: "http://iam:10010"
  graphql: { public_path: /api/graphql, upstream_url: "http://127.0.0.1:4001/graphql" }
services: { iam: {} }
runtimes:
  monolith: { services: [iam], roles: [api], broker: { base_url: "http://127.0.0.1:10000" } }
`;
}
