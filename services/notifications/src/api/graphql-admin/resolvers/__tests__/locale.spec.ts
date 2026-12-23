import { readFileSync } from "node:fs";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { isEnumType, parse } from "graphql";
import { HandlebarsTemplateEngine } from "../../../../infrastructure/templates/HandlebarsTemplateEngine.js";
import { NotificationPreviewInputSchema } from "../../generated/schemas.js";
import { typeResolvers } from "../types.js";

it("SC-nd8n maps regional API codes to Intl locales and back", () => {
  const shared = readFileSync(
    "../../packages/reference-data/graphql/shared-locale.graphql",
    "utf8",
  );
  const schema = buildSubgraphSchema([
    {
      typeDefs: parse(`${shared}\ntype Query { locale: LocaleCode }`),
      resolvers: { LocaleCode: typeResolvers.LocaleCode! },
    },
  ]);
  const locale = schema.getType("LocaleCode");
  if (!isEnumType(locale)) {
    throw new Error("Missing LocaleCode");
  }
  const code = locale.parseValue("pt_BR");
  expect(code).toBe("pt-BR");
  expect(locale.serialize(code)).toBe("pt_BR");
  const input = NotificationPreviewInputSchema().parse({
    key: "alpha.code",
    channel: "EMAIL",
    locale: code,
  });
  const engine = new HandlebarsTemplateEngine();
  const at = "2026-01-15T12:30:00Z";
  const result = engine.render(
    "{{date at}} {{number count}}",
    { at, count: 1234.5 },
    "regional",
    input.locale!,
    "text",
  );
  const date = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(at));
  expect(result).toBe(`${date} 1.234,5`);
});
