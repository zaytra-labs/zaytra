import { randomUUID } from "node:crypto";
import { jest } from "@jest/globals";
import { runWithContext, ServiceContext } from "../../../context/index.js";
import { NotificationTemplateRenderer } from "../../../infrastructure/templates/NotificationTemplateRenderer.js";
import { TemplateDefinitionRegistry } from "../../../infrastructure/templates/TemplateDefinitionRegistry.js";
import type { NotificationKernelServices } from "../../../kernel/types.js";
import { DeliveryExecutionScript } from "../DeliveryExecutionScript.js";

it("SC-nd8m uses the workflow language when the stored recipient language has no template", async () => {
  const key = "alpha.code";
  const definitions = new TemplateDefinitionRegistry([
    {
      service: "alpha",
      value: [
        {
          key,
          title: "Code",
          audience: "USER",
          optional: false,
          channels: ["EMAIL"],
          variables: [],
          templates: ["en", "de"].map((locale) => ({
            channel: "EMAIL" as const,
            locale,
            subject: "Code",
            body: `<p>${locale}</p>`,
          })),
        },
      ],
    },
  ]);
  const renderer = new NotificationTemplateRenderer(definitions, {
    findActiveMany: async () => [],
  } as never);
  const recordRendered = jest.fn();
  const services = {
    renderer,
    repository: {
      txManager: { run: (operation: () => Promise<unknown>) => operation() },
      deliveries: {
        claim: async () => ({
          delivery: { id: "delivery", channel: "EMAIL", locale: "fr" },
          recipient: { email: "sample@example.org", locale: "fr" },
          occurrence: { definitionKey: key },
          data: {},
        }),
        recordRendered,
      },
      settings: { getChannelSetting: async () => null },
    },
  } as unknown as NotificationKernelServices;
  const context = new ServiceContext({
    requestId: "request",
    kernel: {} as never,
    loaders: {} as never,
    locale: "de",
  });
  const result = await runWithContext(context, () =>
    new DeliveryExecutionScript(services).run({
      operation: "claimAndRender",
      deliveryId: "delivery",
    }),
  );
  expect(result).toMatchObject({
    claimed: true,
    input: { html: "<p>de</p>", text: "de", metadata: { locale: "de" } },
  });
  expect(recordRendered).toHaveBeenCalledWith(expect.objectContaining({ locale: "de" }));
});

it.each(["EMAIL", "SMS"] as const)(
  "stores only the protected %s reference and uses the actual code length for SMS",
  async (channel) => {
    const reference = randomUUID();
    const project = { id: randomUUID(), displayName: "Example" };
    const key = channel === "SMS" ? "iam.auth.login_code" : "iam.auth.email_verification";
    const value = channel === "SMS" ? reference : "https://delivery.invalid/" + reference;
    const message = "x".repeat(150) + "{{authentication.reference}}";
    const data = { project, authentication: { reference: value } };
    const registry = new TemplateDefinitionRegistry([
      {
        service: "iam",
        value: [
          {
            key,
            title: "Authentication",
            audience: "USER",
            optional: false,
            channels: [channel],
            defaultChannels: [channel],
            variables: [
              {
                path: "authentication.reference",
                type: channel === "EMAIL" ? "URL" : "STRING",
                required: true,
                description: "Protected reference",
                example: value,
              },
            ],
            templates: [
              channel === "SMS"
                ? { channel, locale: "en", body: message }
                : {
                    channel,
                    locale: "en",
                    subject: "Verify",
                    body: '<a href="{{authentication.reference}}">Verify</a>',
                    plainText: "{{authentication.reference}}",
                  },
            ],
          },
        ],
      },
    ]);
    const renderer = new NotificationTemplateRenderer(registry, {
      findActiveMany: async () => [],
    } as never);
    const recordRendered = jest.fn();
    const services = {
      renderer,
      repository: {
        txManager: { run: (op: () => Promise<unknown>) => op() },
        deliveries: {
          claim: async () => ({
            delivery: {
              id: "delivery",
              channel,
              projectId: project.id,
              locale: "de",
              idempotencyKey: reference,
            },
            occurrence: { definitionKey: key, correlationId: reference },
            recipient: { phone: "+12025550124", email: "sample@example.org", locale: "de" },
            data,
          }),
          recordRendered,
        },
        settings: { getChannelSetting: async () => null },
      },
    } as unknown as NotificationKernelServices;
    const context = new ServiceContext({
      requestId: "auth-test",
      kernel: {} as never,
      loaders: {} as never,
      locale: "en",
    });
    const result = await runWithContext(context, () =>
      new DeliveryExecutionScript(services).run({
        operation: "claimAndRender",
        deliveryId: "delivery",
      }),
    );
    expect(result).toMatchObject({
      claimed: true,
      input: {
        text: expect.stringContaining(value),
        metadata: { locale: "en" },
        ...(channel === "SMS" ? { segmentCount: 1 } : { html: expect.stringContaining(value) }),
      },
    });
    expect(recordRendered).toHaveBeenCalledWith(
      expect.objectContaining({
        renderedContent: expect.objectContaining({ text: expect.stringContaining(value) }),
      }),
    );
  },
);
