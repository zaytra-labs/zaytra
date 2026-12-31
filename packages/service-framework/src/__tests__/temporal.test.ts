import { describe, expect, it, jest } from "@jest/globals";
import { graphql, parse } from "graphql";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { withTemporalScalars } from "@zaytra/graphql-admin-foundation";

const typeDefs = parse(`
  scalar DateTime
  scalar CalendarDate
  scalar LocalDateTime
  type Query { echo(at: DateTime!): DateTime! day(at: CalendarDate!): CalendarDate! civil(at: LocalDateTime!): LocalDateTime! bad: DateTime! }
`);
describe("SC-tm13 shared temporal scalars", () => {
  const echo = jest.fn((_: unknown, args: { at: string }) => args.at);
  const resolvers = withTemporalScalars([typeDefs], {
    Query: { echo, day: echo, civil: echo, bad: () => new Date() },
  });
  const schema = buildSubgraphSchema([{ typeDefs, resolvers }]);
  it("normalizes before resolving inline and variable inputs", async () => {
    const result = await graphql({
      schema,
      source:
        'query($at:DateTime!){echo(at:$at) literal:echo(at:"2026-01-01T00:15:00.123456+02:00") day(at:"2026-01-01") civil(at:"2026-01-01T01:02:03")}',
      variableValues: { at: "2025-12-31T22:15:00.123456Z" },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      echo: "2025-12-31T22:15:00.123456Z",
      literal: "2025-12-31T22:15:00.123456Z",
      day: "2026-01-01",
      civil: "2026-01-01T01:02:03.000000",
    });
  });
  it.each([
    123,
    "2026-02-29T00:00:00Z",
    "2026-01-01",
    "2026-01-01T00:00:00.1234567Z",
    "2026-01-01T00:00:00",
  ])("rejects %s before the resolver", async (at) => {
    echo.mockClear();
    expect(
      (
        await graphql({
          schema,
          source: "query($at:DateTime!){echo(at:$at)}",
          variableValues: { at },
        })
      ).errors,
    ).toBeDefined();
    expect(
      (await graphql({ schema, source: "{echo(at:" + JSON.stringify(at) + ")}" })).errors,
    ).toBeDefined();
    expect(echo).not.toHaveBeenCalled();
  });
  it("rejects Date outputs and conflicting registrations", async () => {
    expect((await graphql({ schema, source: "{bad}" })).errors).toBeDefined();
    expect(() => withTemporalScalars([typeDefs], { DateTime: {} })).toThrow();
  });
});
