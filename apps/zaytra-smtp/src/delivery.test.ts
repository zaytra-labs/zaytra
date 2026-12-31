import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { EmailDeliveryInput } from "@zaytra/broker-contracts";
import {
  deliverEmail,
  normalizeSmtpError,
  smtpMessageId,
  type SmtpDeliveryDependencies,
} from "./delivery.js";
import {
  parseSmtpConfiguration,
  parseSmtpDeploymentPolicy,
  smtpConfigurationError,
  validateSmtpPassword,
  type SmtpConfiguration,
} from "./configuration.js";
import { selectPublicSmtpEndpoints } from "./network.js";

const configuration: SmtpConfiguration = {
  host: "smtp.example.com",
  port: 587,
  security: "STARTTLS",
  username: "mailer@example.com",
};

const delivery: EmailDeliveryInput = {
  channel: "EMAIL",
  deliveryId: "delivery-1",
  idempotencyKey: "idempotency-1",
  projectId: "project-1",
  notificationKey: "iam.auth.login_code",
  correlationId: "correlation-1",
  metadata: {},
  to: [{ email: "user@example.com" }],
  from: { email: "project@example.com", name: "Project" },
  subject: "Login code",
  text: "Your login code is 123456.",
};

test("classifies an explicit DATA 4xx response as retryable", () => {
  const failure = normalizeSmtpError(
    Object.assign(new Error("Temporary failure"), {
      code: "EMESSAGE",
      command: "DATA",
      responseCode: 451,
    }),
  );

  assert.equal(failure.receipt, undefined);
  assert.deepEqual(
    (
      failure.error as Error & {
        details: Record<string, unknown>;
      }
    ).details,
    {
      kind: "TEMPORARY",
      safeToRetry: true,
      acceptedByProvider: false,
      responseCode: 451,
      command: "DATA",
    },
  );
});

test("classifies a DATA disconnect without a response as unknown", () => {
  const failure = normalizeSmtpError(
    Object.assign(new Error("Connection lost"), {
      code: "ETIMEDOUT",
      command: "DATA",
    }),
  );

  assert.equal(failure.receipt, undefined);
  assert.deepEqual(
    (
      failure.error as Error & {
        details: Record<string, unknown>;
      }
    ).details,
    {
      kind: "UNKNOWN",
      safeToRetry: false,
      acceptedByProvider: true,
      command: "DATA",
    },
  );
});

test("retains every public DNS endpoint and filters private addresses", () => {
  const endpoints = selectPublicSmtpEndpoints("smtp.example.com", [
    { address: "10.0.0.10", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 },
    { address: "8.8.8.8", family: 4 },
  ]);

  assert.deepEqual(endpoints, [
    {
      address: "2606:4700:4700::1111",
      family: 6,
      servername: "smtp.example.com",
    },
    {
      address: "8.8.8.8",
      family: 4,
      servername: "smtp.example.com",
    },
  ]);
});

test("allows private SMTP endpoints only when deployment policy opts in", () => {
  assert.throws(
    () => selectPublicSmtpEndpoints("mailpit", [{ address: "172.18.0.5", family: 4 }]),
    (error: Error & { code?: string }) => error.code === "SMTP_HOST_NOT_PUBLIC",
  );
  assert.deepEqual(
    selectPublicSmtpEndpoints("mailpit", [{ address: "172.18.0.5", family: 4 }], true),
    [
      {
        address: "172.18.0.5",
        family: 4,
        servername: "mailpit",
      },
    ],
  );
});

test("continues to reject unsupported addresses when private SMTP is enabled", () => {
  for (const [host, family] of [
    ["0.0.0.0", 4],
    ["224.0.0.1", 4],
    ["::", 6],
    ["ff02::1", 6],
  ] as const) {
    assert.throws(
      () => selectPublicSmtpEndpoints(host, [{ address: host, family }], true),
      (error: Error & { code?: string }) => error.code === "SMTP_HOST_NOT_SUPPORTED",
    );
  }
});

test("allows insecure SMTP only when deployment policy opts in", () => {
  const input = {
    host: "127.0.0.1",
    port: 1025,
    security: "NONE",
  } as const;

  assert.throws(
    () => parseSmtpConfiguration(input),
    (error: Error & { code?: string }) => error.code === "SMTP_CONFIGURATION_INVALID",
  );

  const policy = parseSmtpDeploymentPolicy({
    enabled: true,
    required: true,
    mode: "sandbox",
    allow_private_network: true,
    allow_insecure_smtp: true,
  });
  assert.deepEqual(parseSmtpConfiguration(input, policy), input);
  assert.deepEqual(policy, {
    allowPrivateNetwork: true,
    allowInsecureSmtp: true,
  });
  assert.throws(
    () =>
      parseSmtpConfiguration(
        {
          ...input,
          allow_insecure_smtp: true,
          allow_private_network: true,
        },
        policy,
      ),
    (error: Error & { code?: string }) => error.code === "SMTP_CONFIGURATION_INVALID",
  );
});

test("derives a stable Message-ID from the provider idempotency key (SC-d7p9)", () => {
  const key = "0190f5d2-7c1e-7a4b-9a51-2f3c4d5e6f70:0190f5d2-7c1e-7a4b-9a51-2f3c4d5e6f71";
  assert.equal(
    smtpMessageId(key, "project@mail.example.com"),
    "<0190f5d2-7c1e-7a4b-9a51-2f3c4d5e6f70.0190f5d2-7c1e-7a4b-9a51-2f3c4d5e6f71@mail.example.com>",
  );
  assert.equal(
    smtpMessageId(key, "project@mail.example.com"),
    smtpMessageId(key, "project@mail.example.com"),
  );
  assert.notEqual(
    smtpMessageId(key, "project@mail.example.com"),
    smtpMessageId(`${key}0`, "project@mail.example.com"),
  );
});

test("falls back to the next DNS endpoint after a connection failure", async () => {
  const attemptedHosts: string[] = [];
  const sentMessageIds: unknown[] = [];
  let closed = 0;
  const dependencies: SmtpDeliveryDependencies = {
    resolveEndpoints: async () => [
      {
        address: "2606:4700:4700::1111",
        family: 6,
        servername: "smtp.example.com",
      },
      {
        address: "8.8.8.8",
        family: 4,
        servername: "smtp.example.com",
      },
    ],
    createTransport: (options) => {
      assert.equal(options.secure, false);
      assert.equal(options.requireTLS, true);
      assert.equal(options.tls?.servername, "smtp.example.com");
      const attempt = attemptedHosts.push(String(options.host));
      return {
        sendMail: async (message) => {
          sentMessageIds.push(message.messageId);
          if (attempt === 1) {
            throw Object.assign(new Error("Connection refused"), {
              code: "ECONNREFUSED",
              command: "CONN",
            });
          }
          return {
            envelope: { from: "", to: [] },
            messageId: "message-1",
            accepted: ["user@example.com"],
            rejected: [],
            pending: [],
            response: "250 queued",
            envelopeTime: 0,
            messageTime: 0,
            messageSize: 0,
          };
        },
        close: () => {
          closed += 1;
        },
      };
    },
    now: () => new Date("2026-07-27T12:00:00.000Z"),
  };

  const receipt = await deliverEmail(
    configuration,
    { password: "secret" },
    delivery,
    undefined,
    dependencies,
  );

  assert.deepEqual(attemptedHosts, ["2606:4700:4700::1111", "8.8.8.8"]);
  // The repeat through the other address carries the same Message-ID from the idempotency key.
  assert.deepEqual(sentMessageIds, ["<idempotency-1@example.com>", "<idempotency-1@example.com>"]);
  assert.equal(closed, 2);
  assert.deepEqual(receipt, {
    state: "ACCEPTED",
    providerCode: "smtp",
    providerMessageId: "message-1",
    acceptedAt: "2026-07-27T12:00:00.000000Z",
    responseCode: "250",
  });
});

test("does not use DNS fallback after an explicit SMTP response", async () => {
  let transportsCreated = 0;
  const dependencies: SmtpDeliveryDependencies = {
    resolveEndpoints: async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "1.1.1.1", family: 4 },
    ],
    createTransport: () => {
      transportsCreated += 1;
      return {
        sendMail: async () => {
          throw Object.assign(new Error("Try again later"), {
            code: "EMESSAGE",
            command: "DATA",
            responseCode: 451,
          });
        },
        close: () => undefined,
      };
    },
    now: () => new Date(),
  };

  await assert.rejects(
    deliverEmail(configuration, { password: "secret" }, delivery, undefined, dependencies),
    (error: Error & { details?: Record<string, unknown> }) =>
      error.details?.kind === "TEMPORARY" && error.details.safeToRetry === true,
  );
  assert.equal(transportsCreated, 1);
});

test("disables TLS negotiation for explicitly insecure SMTP", async () => {
  const policy = parseSmtpDeploymentPolicy({
    mode: "sandbox",
    allow_private_network: true,
    allow_insecure_smtp: true,
  });
  let resolvedWithPrivateNetwork = false;
  const dependencies: SmtpDeliveryDependencies = {
    resolveEndpoints: async (_host, allowPrivateNetwork) => {
      resolvedWithPrivateNetwork = allowPrivateNetwork;
      return [{ address: "127.0.0.1", family: 4 }];
    },
    createTransport: (options) => {
      assert.equal(options.secure, false);
      assert.equal(options.requireTLS, false);
      assert.equal(options.ignoreTLS, true);
      assert.equal(options.auth, undefined);
      return {
        sendMail: async () => ({
          envelope: { from: "", to: [] },
          messageId: "message-2",
          accepted: ["user@example.com"],
          rejected: [],
          pending: [],
          response: "250 queued",
          envelopeTime: 0,
          messageTime: 0,
          messageSize: 0,
        }),
        close: () => undefined,
      };
    },
    now: () => new Date("2026-07-28T12:00:00.000Z"),
  };

  const receipt = await deliverEmail(
    {
      host: "127.0.0.1",
      port: 1025,
      security: "NONE",
    },
    {},
    delivery,
    policy,
    dependencies,
  );

  assert.equal(resolvedWithPrivateNetwork, true);
  assert.equal(receipt.state, "ACCEPTED");
});

test("refuses insecure delivery when deployment policy is not enabled", async () => {
  await assert.rejects(
    deliverEmail(
      {
        host: "127.0.0.1",
        port: 1025,
        security: "NONE",
      },
      {},
      delivery,
    ),
    (error: Error & { code?: string }) => error.code === "SMTP_INSECURE_NOT_ALLOWED",
  );
});

test("SC-d7pf reports a missing sender as a configuration failure without connecting", async () => {
  await assert.rejects(
    deliverEmail(
      configuration,
      { password: "secret" },
      { ...delivery, from: undefined },
      undefined,
      {
        resolveEndpoints: () =>
          assert.fail("A delivery without a sender must not reach the network"),
        createTransport: () =>
          assert.fail("A delivery without a sender must not open a connection"),
        now: () => new Date(),
      },
    ),
    {
      code: "SMTP_SENDER_REQUIRED",
      details: { kind: "CONFIGURATION", safeToRetry: false, acceptedByProvider: false },
    },
  );
});

test("rejects a blank SMTP password", () => {
  assert.throws(
    () => validateSmtpPassword("   "),
    (error: Error & { code?: string }) => error.code === "SMTP_PASSWORD_INVALID",
  );
  assert.equal(validateSmtpPassword("  intentional spaces  "), "  intentional spaces  ");
});

test("preserves normalized configuration errors", () => {
  const error = smtpConfigurationError("SMTP_CONFIGURATION_INVALID", "Invalid SMTP configuration");
  const failure = normalizeSmtpError(error);

  assert.equal(failure.error, error);
});

test("rejects Mailpit allowances in live deployments", () => {
  assert.throws(
    () => parseSmtpDeploymentPolicy({ mode: "live", allow_private_network: true }),
    (error: Error & { code?: string }) => error.code === "SMTP_DEPLOYMENT_CONFIGURATION_INVALID",
  );
  assert.throws(
    () => parseSmtpDeploymentPolicy({ mode: "live", allow_insecure_smtp: true }),
    (error: Error & { code?: string }) => error.code === "SMTP_DEPLOYMENT_CONFIGURATION_INVALID",
  );
  assert.deepEqual(parseSmtpDeploymentPolicy({ mode: "live" }), {
    allowPrivateNetwork: false,
    allowInsecureSmtp: false,
  });
});
