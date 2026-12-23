import type { NotificationDefinitionDeclaration } from "@zaytra/service-config";
import { NotificationTemplateRenderer } from "../NotificationTemplateRenderer.js";
import { TemplateDefinitionRegistry } from "../TemplateDefinitionRegistry.js";

const definition: NotificationDefinitionDeclaration = {
  key: "alpha.shift.schedule",
  title: "Schedule",
  audience: "USER",
  optional: false,
  channels: ["EMAIL"],
  variables: [
    {
      path: "shifts",
      type: "ARRAY",
      required: true,
      description: "Shifts",
      children: [{ path: "shifts.date", type: "STRING", required: true, description: "Date" }],
    },
  ],
  templates: [
    {
      channel: "EMAIL",
      locale: "en",
      subject: "Schedule",
      body: "<ul>{{#each shifts}}<li>{{date}}</li>{{/each}}</ul>",
    },
  ],
};

describe("NotificationTemplateRenderer", () => {
  it("SC-nd5b names the definition, channel and part of a default template issue", () => {
    const registry = new TemplateDefinitionRegistry([{ service: "alpha", value: [definition] }]);
    expect(() => new NotificationTemplateRenderer(registry, {} as never)).toThrow(
      /Invalid default template alpha\.shift\.schedule\/EMAIL: INVALID_HELPER_ARGUMENTS in BODY at \d+:\d+: .*a variable named "date" must be renamed/,
    );
  });
});

describe("Project identity and template language", () => {
  const key = "alpha.auth.code";
  const project = { id: "project-id", displayName: "Example" };
  const registry = new TemplateDefinitionRegistry([
    {
      service: "alpha",
      value: [
        {
          key,
          title: "Code",
          audience: "USER",
          optional: false,
          channels: ["EMAIL"],
          variables: [{ path: "auth.code", type: "STRING", required: true, description: "Code" }],
          templates: ["en", "de"].map((locale) => ({
            channel: "EMAIL" as const,
            locale,
            subject: "{{project.displayName}}",
            body: "<p>{{project.id}}</p>",
          })),
        },
      ],
    },
  ]);
  const renderer = new NotificationTemplateRenderer(registry, {
    findActiveMany: async () => [],
  } as never);
  it.each([
    "phone",
    "email",
    "brand.primaryColor",
    "address.city",
    "socialLinks",
    "defaultLocale",
    "timezone",
  ])("SC-nd3b rejects project.%s", (field) => {
    expect(
      renderer.validateSources({
        key,
        channel: "EMAIL",
        subjectTemplate: "Code",
        bodyTemplate: `{{project.${field}}}`,
      }),
    ).not.toHaveLength(0);
  });
  it("SC-nd8m uses recipient, event, then English even when the recipient locale is missing", async () => {
    const input = { key, channel: "EMAIL" as const, data: { project, auth: { code: "123" } } };
    const recipient = await renderer.render({ ...input, recipientLocale: "de", eventLocale: "en" });
    expect(recipient).toMatchObject({
      locale: "de",
      subject: project.displayName,
      html: "<p>project-id</p>",
    });
    expect(
      await renderer.render({ ...input, recipientLocale: "fr", eventLocale: "de" }),
    ).toMatchObject({ locale: "de" });
    expect(await renderer.render({ ...input, recipientLocale: "fr" })).toMatchObject({
      locale: "en",
    });
  });
});
