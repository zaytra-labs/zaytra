import type { NotificationDefinitionDeclaration } from "@zaytra/service-config";
import { TemplateDefinitionRegistry } from "../TemplateDefinitionRegistry.js";

const definition = (
  overrides: Partial<NotificationDefinitionDeclaration> = {},
): NotificationDefinitionDeclaration => ({
  key: "alpha.auth.code",
  title: "Code",
  audience: "USER",
  optional: false,
  variables: [{ path: "auth.code", type: "STRING", required: true, description: "Code" }],
  templates: [
    { channel: "EMAIL", locale: "en", subject: "Code", body: "<p>{{auth.code}}</p>" },
    { channel: "SMS", locale: "en", body: "{{auth.code}}" },
  ],
  ...overrides,
});

describe("TemplateDefinitionRegistry", () => {
  it("builds definitions from service contributions with the project envelope", () => {
    const registry = new TemplateDefinitionRegistry([
      {
        service: "alpha",
        value: [definition({ retention: { snapshotDays: 7, renderedContentHours: 1 } })],
      },
    ]);
    const built = registry.get("alpha.auth.code");

    expect(built.service).toBe("alpha");
    expect(built.triggers).toEqual([{ kind: "ACTION" }]);
    expect(built.allowedChannels).toEqual(["EMAIL", "SMS"]);
    expect(built.defaultChannels).toEqual(["EMAIL"]);
    expect(built.recipientPolicy).toBe("SNAPSHOT");
    expect(built.retentionPolicy).toEqual({ snapshotDays: 7, renderedContentHours: 1 });
    expect(built.variables.map((variable) => variable.path)).toContain("project.displayName");
    expect(
      built.variables
        .map((variable) => variable.path)
        .filter((path) => path.startsWith("project.")),
    ).toEqual(["project.id", "project.displayName"]);
    // The contract covers the producer's data; `project` is attached by Notifications (SC-nd6a).
    expect(() => built.dataSchema.parse({ auth: { code: "123456" } })).not.toThrow();
    expect(() =>
      built.dataSchema.parse({ auth: { code: "123456" }, project: { id: "p" } }),
    ).toThrow();
    expect(() => built.dataSchema.parse({ auth: { code: "123456", debug: true } })).toThrow();
    expect(() => built.dataSchema.parse({})).toThrow();
    expect(built.sampleData).toEqual({ auth: { code: "code" } });
  });

  it("builds the sample data from variable examples (SC-nd7a)", () => {
    const registry = new TemplateDefinitionRegistry([
      {
        service: "alpha",
        value: [
          definition({
            variables: [
              {
                path: "auth.code",
                type: "STRING",
                required: true,
                description: "Code",
                example: "482915",
              },
            ],
          }),
        ],
      },
    ]);
    expect(registry.get("alpha.auth.code").sampleData).toEqual({ auth: { code: "482915" } });
  });

  it("rejects an example that does not match its variable", () => {
    expect(
      () =>
        new TemplateDefinitionRegistry([
          {
            service: "alpha",
            value: [
              definition({
                variables: [
                  {
                    path: "auth.code",
                    type: "NUMBER",
                    required: true,
                    description: "Code",
                    example: "not a number",
                  },
                ],
                templates: [
                  { channel: "EMAIL", locale: "en", subject: "Code", body: "<p>{{auth.code}}</p>" },
                  { channel: "SMS", locale: "en", body: "{{auth.code}}" },
                ],
              }),
            ],
          },
        ]),
    ).toThrow(/invalid data contract/u);
  });

  it("SC-nd1b: rejects keys that are not prefixed by the contributing service", () => {
    expect(
      () => new TemplateDefinitionRegistry([{ service: "beta", value: [definition()] }]),
    ).toThrow(/prefixed by its service beta/u);
  });

  it("rejects duplicate keys and missing default templates", () => {
    expect(
      () =>
        new TemplateDefinitionRegistry([
          { service: "alpha", value: [definition()] },
          { service: "alpha", value: [definition()] },
        ]),
    ).toThrow(/Duplicate notification definition/u);
    expect(
      () =>
        new TemplateDefinitionRegistry([
          { service: "alpha", value: [definition({ templates: [] })] },
        ]),
    ).toThrow(/no default en EMAIL template/u);
  });

  it("indexes event triggers", () => {
    const registry = new TemplateDefinitionRegistry([
      { service: "alpha", value: [definition({ triggerEventType: "alphaCodeIssued" })] },
    ]);
    expect(registry.listEventTypes()).toEqual(["alphaCodeIssued"]);
    expect(registry.forEvent("alphaCodeIssued").map(({ key }) => key)).toEqual(["alpha.auth.code"]);
  });
});

it("SC-nd5a: a channel without its English template stops the registry", () => {
  const [emailTemplate] = definition().templates;
  expect(
    () =>
      new TemplateDefinitionRegistry([
        {
          service: "alpha",
          value: [definition({ channels: ["EMAIL", "SMS"], templates: [emailTemplate!] })],
        },
      ]),
  ).toThrow(/no default en SMS template/u);
});

it("SC-nd6v: a private audit contract alone gives its event no template and no trigger", () => {
  const registry = TemplateDefinitionRegistry.fromServiceDeclarations([
    {
      service: "alpha",
      roles: ["api"],
      groups: [],
      workflows: [],
      queues: [],
      contributions: {
        notificationDefinitions: [{ ...definition(), triggerEventType: "alphaCodeCreated" }],
        auditContracts: [
          { eventType: "alphaSecretRotated", privateOnly: true, scope: "ORGANIZATION" },
        ],
      },
    },
  ]);
  expect(registry.forEvent("alphaCodeCreated")).toHaveLength(1);
  expect(registry.forEvent("alphaSecretRotated")).toEqual([]);
  expect(registry.listEventTypes()).toEqual(["alphaCodeCreated"]);
});
