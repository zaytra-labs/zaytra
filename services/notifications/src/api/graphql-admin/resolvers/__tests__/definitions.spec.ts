import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { buildSchema, graphql } from "graphql";
import { AuthProvider } from "../../../../kernel/Authorizable.js";
import { ServiceContext } from "../../../../context/types.js";
import { Loader } from "../../../../loaders/Loader.js";
import { TemplateDefinitionRegistry } from "../../../../infrastructure/templates/TemplateDefinitionRegistry.js";
import { NotificationTemplateRenderer } from "../../../../infrastructure/templates/NotificationTemplateRenderer.js";
import { resolvers } from "../index.js";

const schema = buildSchema(`
  type Query { notificationDefinitions(key: String): [Definition!]! }
  type Definition {
    key: String!
    channelSettings: [Channel!]!
    activeChannels: [String!]!
    template(channel: String!, locale: String!): Template!
  }
  type Channel { channel: String! enabled: Boolean! }
  type Template { key: String! channel: String! locale: String! bodyTemplate: String! }
`);
schema.getQueryType()!.getFields().notificationDefinitions!.resolve =
  resolvers.Query.notificationDefinitions;

function fixture(project: string) {
  const definitions = new TemplateDefinitionRegistry([
    {
      service: "alpha",
      value: ["alpha.code", "alpha.link"].map((key) => ({
        key,
        title: "Notification",
        audience: "USER" as const,
        optional: false,
        variables: [
          { path: "auth.code", type: "STRING" as const, required: true, description: "Code" },
        ],
        templates: [
          {
            channel: "EMAIL" as const,
            locale: "en",
            subject: "Code",
            body: "<p>Code: {{auth.code}}</p>",
          },
          {
            channel: "EMAIL" as const,
            locale: "de",
            subject: "Code",
            body: "<p>DE {{auth.code}}</p>",
          },
          { channel: "SMS" as const, locale: "en", body: "{{auth.code}}" },
        ],
      })),
    },
  ]);
  const findActiveMany = jest.fn(async (_keys: readonly unknown[]) => []);
  const getChannelSettings = jest.fn(async (keys: readonly { key: string; channel: string }[]) =>
    keys.map(({ key, channel }) => ({
      definitionKey: key,
      channel,
      enabled: project === "first",
    })),
  );
  const renderer = new NotificationTemplateRenderer(definitions, { findActiveMany } as never);
  const ctx = new ServiceContext({
    requestId: project,
    project: { id: project, organizationId: "org" } as never,
    user: { id: "user" } as never,
    kernel: { definitions } as never,
    loaders: new Loader({ settings: { getChannelSettings } } as never, renderer),
  });
  const read = (key?: string) =>
    graphql({
      schema,
      contextValue: ctx,
      variableValues: { key },
      source: `query Definitions($key:String) {
      selected: notificationDefinitions(key:$key) {
        key activeChannels channelSettings { channel enabled }
        en: template(channel:"EMAIL",locale:"en") { key channel locale bodyTemplate }
        duplicate: template(channel:"EMAIL",locale:"en") { key }
        de: template(channel:"EMAIL",locale:"de") { locale }
        sms: template(channel:"SMS",locale:"en") { channel }
      }
    }`,
    });
  return { definitions, findActiveMany, getChannelSettings, read };
}

describe("Notification definition children", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  it("selects before loading and batches by parent, locale and channel within one request", async () => {
    jest.spyOn(AuthProvider.prototype, "authorize").mockResolvedValue(true);
    const first = fixture("first");
    const list = jest.spyOn(first.definitions, "list");
    const result = await first.read("alpha.code");
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      selected: [
        {
          key: "alpha.code",
          activeChannels: ["EMAIL", "SMS"],
          en: { key: "alpha.code", locale: "en" },
          duplicate: { key: "alpha.code" },
          de: { locale: "de" },
          sms: { channel: "SMS" },
        },
      ],
    });
    expect(list).not.toHaveBeenCalled();
    expect(first.getChannelSettings).toHaveBeenCalledTimes(1);
    expect(first.getChannelSettings.mock.calls[0]![0]).toHaveLength(2);
    expect(first.findActiveMany).toHaveBeenCalledTimes(1);
    expect(first.findActiveMany.mock.calls[0]![0]).toHaveLength(4);
    const other = fixture("other");
    const second = await other.read();
    expect(second.errors).toBeUndefined();
    expect(second.data?.selected).toHaveLength(2);
    expect(second.data?.selected).toMatchObject([{ activeChannels: [] }, { activeChannels: [] }]);
    expect(other.getChannelSettings).toHaveBeenCalledTimes(1);
    expect(other.getChannelSettings.mock.calls[0]![0]).toHaveLength(4);
    expect(other.findActiveMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, "FORBIDDEN"],
    [true, "NOT_FOUND"],
  ] as const)("checks read access before key discovery (%s)", async (allowed, code) => {
    jest.spyOn(AuthProvider.prototype, "authorize").mockResolvedValue(allowed);
    const subject = fixture("first");
    const exists = jest.spyOn(subject.definitions, "has");
    const result = await subject.read("unknown.key");
    expect(result.errors).toMatchObject([{ path: ["selected"], extensions: { code } }]);
    expect(exists).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(subject.getChannelSettings).not.toHaveBeenCalled();
    expect(subject.findActiveMany).not.toHaveBeenCalled();
  });
});
