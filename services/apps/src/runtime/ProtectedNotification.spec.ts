import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@jest/globals";
import { CompactEncrypt, importJWK } from "jose";
import type { AppManifest } from "@zaytra/app-sdk";
import type { Notifications } from "@zaytra/broker-contracts";
import type { AddressInfo } from "node:net";
import type { Config } from "@zaytra/service-config";
import {
  ActionRegistry,
  BrokerDirectory,
  BrokerHttpServer,
  BrokerHttpClient,
  BrokerRuntimeRouter,
  BrokerManifestStore,
  ServiceBroker,
} from "@zaytra/service-runtime";
import { AppsPlatformActions } from "../control-plane/AppsPlatformActions.js";
import { AppBrokerFacadeFactory } from "./AppBrokerFacadeFactory.js";
import { AppContextRunner } from "./AppContextRunner.js";
import { AppsRuntimeRouter } from "./AppsRuntimeRouter.js";
import { withProtectedNotification } from "./ProtectedNotification.js";

const projectId = randomUUID(),
  organizationId = randomUUID(),
  installationId = randomUUID();
const appCode = "mailer";
const manifest = {
  schemaVersion: 1,
  http: { public: false },
  code: appCode,
  version: "1.0.0",
  displayName: "Mail",
  description: "Local test",
  secrets: { adminWritable: [] },
  lifecycle: { readinessAction: "ready", checkReadinessAction: "check" },
  permissions: [],
  capabilities: [
    { key: "notifications", routingMode: "broadcast", operations: { deliver: "deliver" } },
  ],
  workflows: {},
  graphql: { admin: false },
} as AppManifest;

function harness(channel: "EMAIL" | "SMS", emailCode = false) {
  const deliveryId = randomUUID(),
    reference = randomUUID();
  const idempotencyKey = deliveryId + ":" + installationId;
  const code = channel === "SMS" || emailCode;
  const secret = code
    ? "817254"
    : "https://iam.example.test/reset-password/one-use-ticket?ref=X&lang=en";
  const marker = code ? reference : "https://delivery.invalid/" + reference;
  const records: unknown[] = [];
  const observed: string[] = [];
  const registry = new ActionRegistry();
  const apps = new ServiceBroker(registry, { serviceName: "apps" });
  const iam = new ServiceBroker(registry, { serviceName: "iam" });
  const context = {
    appCode,
    installationId,
    organizationId,
    projectId,
    appVersion: "1.0.0",
    grantedScopes: [],
  };
  const contextRunner = new AppContextRunner();
  const facade = new AppBrokerFacadeFactory().create({
    appCode,
    manifest,
    broker: apps,
    contextRunner,
    installations: {} as never,
    scheduleOutcomes: { record: async () => undefined },
  });
  let failure: "TEMPORARY" | "UNKNOWN" | undefined;
  facade.register<
    Notifications.NotificationDeliveryInput,
    Notifications.NotificationDeliveryReceipt
  >("deliver", (input) => {
    if (!input) {
      throw new Error("Missing message");
    }
    observed.push(input.text);
    if (input.channel === "EMAIL") {
      observed.push(input.html!);
    }
    if (failure) {
      throw Object.assign(new Error(secret), {
        code: secret,
        details: {
          safeToRetry: true,
          acceptedByProvider: failure === "UNKNOWN",
          providerResponse: secret,
        },
      });
    }
    return {
      state: "DELIVERED",
      providerCode: secret,
      providerMessageId: secret,
      responseCode: secret,
    };
  });
  iam.register(
    "sealAuthDelivery",
    async (input: Notifications.SealNotificationContent | undefined, caller) => {
      if (!input) {
        throw new Error("Missing protected request");
      }
      expect(caller.caller.service).toBe("apps");
      expect(caller.app).toBeUndefined();
      expect(input).toMatchObject({
        deliveryId,
        installationId,
        organizationId,
        projectId,
        reference,
        channel,
      });
      const sealed = await new CompactEncrypt(new TextEncoder().encode(secret))
        .setProtectedHeader({ alg: "ECDH-ES", enc: "A256GCM", kid: idempotencyKey })
        .encrypt(await importJWK(input.publicKey, "ECDH-ES"));
      records.push({ input, sealed });
      return { sealed };
    },
  );
  const router = new AppsRuntimeRouter(
    apps,
    { get: () => ({ status: "READY", definition: { manifest } }) } as never,
    { resolve: async () => context } as never,
  );
  const actions = new AppsPlatformActions(
    apps,
    {
      resolveActiveProjectCapabilityRouteForInstallation: async () => ({
        appCode,
        installationId,
        appVersion: "1.0.0",
        targetAction: "deliver",
      }),
    } as never,
    router,
    { structuredFailures: () => false } as never,
  );
  const emailPurpose = emailCode ? "email_otp" : "recovery";
  const content: Notifications.ProtectedNotificationContent = {
    applicationId: randomUUID(),
    realmId: randomUUID(),
    reference,
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    purpose: channel === "SMS" ? "phone_otp" : emailPurpose,
  };
  const common = {
    deliveryId,
    projectId,
    idempotencyKey,
    correlationId: reference,
    text: "Action " + marker,
    metadata: { protectedContent: content },
  };
  const delivery: Notifications.NotificationDeliveryInput =
    channel === "SMS"
      ? {
          ...common,
          notificationKey: "iam.auth.login_code",
          channel: "SMS",
          to: "+12025550129",
          encoding: "GSM_7",
          segmentCount: 1,
        }
      : {
          ...common,
          notificationKey: emailCode ? "iam.auth.login_code" : "iam.auth.password_reset",
          channel: "EMAIL",
          to: [{ email: "a@example.test" }],
          subject: "Reset",
          html: `<a href="${marker}">Reset</a>`,
        };
  const invoke = async (service = "notifications") => {
    const params = {
      projectId,
      installationId,
      capability: "notifications",
      operation: "deliver",
      input: delivery,
    };
    records.push(params);
    try {
      const response = await actions.executeCapability(params, {
        caller: { kind: "action", service },
      } as never);
      records.push(response);
      return response.data;
    } catch (error) {
      records.push({ message: (error as Error).message, error });
      throw error;
    }
  };
  return {
    invoke,
    records,
    observed,
    secret,
    delivery,
    content,
    fail: (kind?: typeof failure) => {
      failure = kind;
    },
    direct: () => apps.callAsApp("apps.mailer.deliver", delivery, context),
    /** Calls the handler of an installation while the dispatch of `delivery` is active. */
    during: (input: Notifications.NotificationDeliveryInput, installation = installationId) =>
      withProtectedNotification(installationId, delivery, () =>
        apps.callAsApp("apps.mailer.deliver", input, { ...context, installationId: installation }),
      ),
  };
}

it("SC-d9s5: only the selected handler of a valid send receives the code", async () => {
  const h = harness("SMS");
  const { delivery } = h;
  if (delivery.channel !== "SMS") {
    throw new Error("Missing SMS fixture");
  }
  const denied = { code: "PROTECTED_NOTIFICATION_FAILED", details: { kind: "PERMANENT" } };
  await expect(h.direct()).rejects.toMatchObject(denied);
  await expect(h.during({ ...delivery })).rejects.toMatchObject(denied);
  await expect(h.during({ ...delivery, to: "+12025550130" })).rejects.toMatchObject(denied);
  await expect(h.during(delivery, randomUUID())).rejects.toMatchObject(denied);
  expect(h.observed).toHaveLength(0);
  expect(h.records).toHaveLength(0);

  await expect(h.during(delivery)).resolves.toMatchObject({ state: "DELIVERED" });
  expect(h.observed).toEqual(["Action " + h.secret]);

  h.fail("TEMPORARY");
  const failure = await h.invoke().catch((error: unknown) => error);
  expect(h.observed).toHaveLength(2);
  expect(failure).toMatchObject({ message: "Protected notification delivery failed" });
  expect(JSON.stringify([failure, (failure as Error).message, h.records])).not.toContain(h.secret);
});

describe.each(["SMS", "EMAIL"] as const)(
  "Protected %s at the installed provider boundary",
  (channel) => {
    it("only materializes inside the App callback, strips an echoed secret and retries the same reference", async () => {
      const h = harness(channel);
      h.fail("TEMPORARY");
      await expect(h.invoke()).rejects.toMatchObject({
        name: "KernelError",
        code: "PROTECTED_NOTIFICATION_FAILED",
        message: "Protected notification delivery failed",
        retryable: true,
        details: { kind: "TEMPORARY", safeToRetry: true },
      });
      h.fail();
      await expect(h.invoke()).resolves.toEqual({ state: "DELIVERED", providerCode: appCode });
      expect(h.observed.filter((text) => text === "Action " + h.secret)).toHaveLength(2);
      if (channel === "EMAIL") {
        expect(h.observed[1]).toContain("&amp;lang=en");
      }
      expect(JSON.stringify(h.records).includes(h.secret)).toBe(false);
      expect(h.delivery.text).toContain(h.content.reference);
    });
    it("SC-d9s7 keeps a possible provider acceptance non-retryable across the broker", async () => {
      const h = harness(channel);
      h.fail("UNKNOWN");
      await expect(h.invoke()).rejects.toMatchObject({
        name: "KernelError",
        code: "PROTECTED_NOTIFICATION_FAILED",
        retryable: false,
        details: { kind: "UNKNOWN", safeToRetry: false },
      });
      expect(JSON.stringify(h.records)).not.toContain(h.secret);
    });
    it("rejects other services, direct App calls, mismatched projects and expired requests before requesting the value", async () => {
      const h = harness(channel);
      await expect(h.invoke("media")).rejects.toThrow();
      await expect(h.direct()).rejects.toThrow();
      h.delivery.projectId = randomUUID();
      await expect(h.invoke()).rejects.toThrow();
      h.delivery.projectId = projectId;
      h.content.expiresAt = new Date(0).toISOString();
      await expect(h.invoke()).rejects.toThrow();
      expect(h.observed).toHaveLength(0);
      expect(h.records.some((row) => "sealed" in (row as object))).toBe(false);
    });
  },
);

it.each([
  '<img src="LINK">',
  '<a href="https://example.test/?q=LINK">Other</a>',
  '<img alt=">" title=" LINK ">',
  `<div title="<a href='LINK'">Text</div>`,
  "<style>p { background: url(LINK) }</style>",
  "<title>LINK</title>",
  "<textarea>LINK</textarea>",
  '<script type="application/json">LINK</script>',
  "<xmp>LINK</xmp>",
  "<template><p>LINK</p></template>",
  "<!-- LINK -->",
  '<svg><a href="LINK">Text</a></svg>',
  '<p>LINK</p><div data-label="LINK"></div>',
  '<a href="LINK" href="LINK">Link</a>',
])(
  "SC-d9s8: rejects a protected value outside a visible HTML text node or complete anchor href in %s",
  async (template) => {
    const h = harness("EMAIL");
    if (h.delivery.channel !== "EMAIL") {
      throw new Error("Missing email fixture");
    }
    h.delivery.html = template.replaceAll(
      "LINK",
      "https://delivery.invalid/" + h.content.reference,
    );
    await expect(h.invoke()).rejects.toMatchObject({ details: { kind: "PERMANENT" } });
    expect(h.observed).toHaveLength(0);
    expect(JSON.stringify(h.records)).not.toContain(h.secret);
  },
);

it("SC-d9s8: renders an email OTP as text but never as an anchor destination", async () => {
  const h = harness("EMAIL", true);
  if (h.delivery.channel !== "EMAIL") {
    throw new Error("Missing email fixture");
  }
  await expect(h.invoke()).rejects.toMatchObject({ details: { kind: "PERMANENT" } });
  expect(h.observed).toHaveLength(0);
  h.delivery.html = `<p title=">"><strong>${h.content.reference}</strong></p>`;
  await expect(h.invoke()).resolves.toMatchObject({ state: "DELIVERED" });
  expect(h.observed[1]).toContain(">" + h.secret + "<");
  expect(JSON.stringify(h.records)).not.toContain(h.secret);
});

it("preserves retry safety through the HTTP broker without provider diagnostics", async () => {
  const h = harness("EMAIL");
  const config: Config = {
    global: { environment: "development", log_level: "debug", runtime: "core", instance: "test" },
    runtimes: {
      core: {
        services: ["notifications"],
        roles: ["api"],
        broker: { base_url: "http://127.0.0.1:1" },
        health_port: 8081,
        provenance: [],
      },
      providers: {
        services: ["apps"],
        roles: ["api"],
        broker: { base_url: "http://127.0.0.1:1" },
        health_port: 8081,
        provenance: [],
      },
    },
    services: { notifications: {}, apps: {} },
  };
  const registry = new ActionRegistry();
  const directory = new BrokerDirectory();
  const owner = new ServiceBroker(registry, { serviceName: "apps" }, null, undefined, directory);
  owner.register("executeCapability", async (_params, context) => h.invoke(context.caller.service));
  const authToken = randomUUID();
  const server = new BrokerHttpServer(
    {
      config: { ...config, global: { ...config.global, runtime: "providers" } },
      authToken,
      authTokens: { core: authToken, providers: authToken },
      listenHost: "127.0.0.1",
      listenPort: 0,
    },
    directory,
    registry,
    null,
  );
  await server.onApplicationBootstrap();
  try {
    server.markReady();
    config.runtimes.providers!.broker!.base_url =
      "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const options = { config, authToken, requestTimeoutMs: 5000 };
    const router = new BrokerRuntimeRouter(
      options,
      new BrokerHttpClient(options),
      new BrokerManifestStore(),
    );
    const client = new ServiceBroker(
      new ActionRegistry(),
      { serviceName: "notifications" },
      null,
      router,
    );
    for (const kind of ["TEMPORARY", "UNKNOWN"] as const) {
      h.fail(kind);
      await expect(client.call("apps.executeCapability", {})).rejects.toMatchObject({
        name: "KernelError",
        code: "PROTECTED_NOTIFICATION_FAILED",
        message: "Protected notification delivery failed",
        retryable: kind === "TEMPORARY",
        details: { kind, safeToRetry: kind === "TEMPORARY" },
      });
    }
    expect(h.observed.filter((value) => value === "Action " + h.secret)).toHaveLength(2);
    expect(JSON.stringify(h.records)).not.toContain(h.secret);
  } finally {
    await server.onModuleDestroy();
  }
});
