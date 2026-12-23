import {
  MigrationNotificationChannelDocument,
  LocaleCode,
  NotificationChannel,
  NotificationDefinitionChildrenDocument,
  NotificationDraftDocument,
  NotificationSettingsDocument,
} from "../../../../../codegen/graphql.js";
import { siblingProject } from "../../../../../fixtures/audit.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-gq47",
    surfaces: ["Query.notificationDefinitions", "Query.notificationPreview"],
    aspects: ["happy-path", "validation"],
    title:
      "definition children use their parent key and a draft preview leaves the active template unchanged",
  },
  async ({ request, endpoints }) => {
    const { headers, suffix } = await session(request, endpoints);
    const key = "iam.auth.login_code";
    const settings = () =>
      graphql(request, endpoints.gateway, NotificationSettingsDocument, { key }, headers);
    const initial = await settings();
    expect(initial.notificationDefinitions).toHaveLength(1);
    const [definition] = initial.notificationDefinitions;
    expect(definition).toMatchObject({
      key,
      email: { key, channel: "EMAIL", locale: "en" },
      sms: { key, channel: "SMS", locale: "en" },
    });
    expect(definition.channelSettings.every((s) => s.definitionKey === key)).toBe(true);
    const preview = (body: string) =>
      graphql(request, endpoints.gateway, NotificationDraftDocument, { key, body }, headers);
    const mistaken = await preview("<p>{{authentication.unknown}}</p>");
    expect(mistaken.notificationPreview).toMatchObject({
      preview: null,
      userErrors: [{ code: "UNKNOWN_VARIABLE", field: ["bodyTemplate"] }],
    });
    const draft = await preview(`<p>Draft ${suffix} {{authentication.reference}}</p>`);
    expect(draft.notificationPreview.userErrors).toEqual([]);
    expect(draft.notificationPreview.preview?.html).toContain(suffix);
    expect(await settings()).toEqual(initial);
    const unknown = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        NotificationSettingsDocument,
        { key: "absent.definition" },
        headers,
      )
    ).response;
    expect((await unknown.json()).errors).toMatchObject([{ extensions: { code: "NOT_FOUND" } }]);
  },
);

zaytraTest(
  {
    sc: ["SC-gq48", "SC-gq49"],
    surface: "Query.notificationDefinitions",
    aspects: ["happy-path", "tenant-isolation"],
    title:
      "templates and channel settings stay separate by project, definition, channel and locale",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const sibling = await siblingProject(request, endpoints.gateway, owner);
    const read = async (headers: Record<string, string>) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          NotificationDefinitionChildrenDocument,
          { first: LocaleCode.En, second: LocaleCode.De },
          headers,
        )
      ).notificationDefinitions;
    const defaults = await read(owner.headers);
    expect(defaults.length).toBeGreaterThan(1);
    for (const { key, defaultChannels, channelSettings, first } of defaults) {
      expect(first).toMatchObject({ key, channel: "EMAIL", locale: "en", source: "DEFAULT" });
      expect(channelSettings.map(({ channel }) => channel).sort()).toEqual(["EMAIL", "SMS"]);
      for (const { definitionKey, channel, enabled } of channelSettings) {
        expect({ definitionKey, enabled }).toEqual({
          definitionKey: key,
          enabled: defaultChannels.includes(channel),
        });
      }
    }

    const key = "iam.auth.login_code";
    const bodies = {
      [LocaleCode.En]: "<p>English {{authentication.reference}}</p>",
      [LocaleCode.De]: "<p>Nur de</p>",
    };
    const original = defaults.find((definition) => definition.key === key)!;
    const enabled = !original.defaultChannels.includes(NotificationChannel.Email);
    const { notificationConfigurationUpdate: updated } = await graphql(
      request,
      endpoints.gateway,
      MigrationNotificationChannelDocument,
      {
        operations: {
          channels: [{ values: { key, channel: NotificationChannel.Email, enabled } }],
          templates: [LocaleCode.En, LocaleCode.De].map((locale) => ({
            values: {
              key,
              channel: NotificationChannel.Email,
              locale,
              subjectTemplate: "Code",
              bodyTemplate: bodies[locale as keyof typeof bodies],
            },
          })),
        },
      },
      owner.headers,
    );
    expect(updated.userErrors).toEqual([]);
    expect(updated.operationResults).toEqual(Array(3).fill({ applied: true, errors: [] }));

    const changed = {
      ...original,
      channelSettings: original.channelSettings.map((setting) =>
        setting.channel === NotificationChannel.Email ? { ...setting, enabled } : setting,
      ),
      first: { ...original.first, source: "REVISION", bodyTemplate: bodies.en },
      second: { ...original.second, locale: "de", source: "REVISION", bodyTemplate: bodies.de },
    };
    expect(await read(owner.headers)).toEqual(
      defaults.map((definition) => (definition.key === key ? changed : definition)),
    );
    expect(await read(sibling.headers)).toEqual(defaults);
  },
);
