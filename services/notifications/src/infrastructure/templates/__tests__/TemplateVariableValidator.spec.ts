import { TemplateVariableValidator } from "../TemplateVariableValidator.js";

describe("TemplateVariableValidator", () => {
  const variables = [
    {
      path: "order.items",
      type: "ARRAY" as const,
      required: true,
      description: "Items",
      children: [
        { path: "order.items.title", type: "STRING" as const, required: true, description: "T" },
      ],
    },
    { path: "order.number", type: "STRING" as const, required: true, description: "Number" },
    { path: "order.placedAt", type: "DATE" as const, required: true, description: "Placed at" },
    { path: "order.total", type: "NUMBER" as const, required: true, description: "Total" },
  ];

  it("accepts the length of a catalogued array", () => {
    const issues = new TemplateVariableValidator().validate(
      "{{#if order.items.length}}{{order.items.length}} items{{/if}}",
      variables,
    );
    expect(issues).toEqual([]);
  });

  it("rejects the length of a non-array variable", () => {
    const issues = new TemplateVariableValidator().validate("{{order.number.length}}", variables);
    expect(issues.map((issue) => issue.code)).toEqual(["UNKNOWN_VARIABLE"]);
  });

  it("accepts the date styles and a single number value", () => {
    const issues = new TemplateVariableValidator().validate(
      '{{date order.placedAt}} {{date order.placedAt "date"}} {{default (date order.placedAt "time") "-"}} {{number order.total}}',
      variables,
    );
    expect(issues).toEqual([]);
  });

  it("rejects helper arguments that fail at render time", () => {
    const issues = new TemplateVariableValidator().validate(
      '{{date order.placedAt "Europe/Kyiv"}} {{date order.placedAt order.number}} {{number order.total "uk"}} {{default (date) "-"}}',
      variables,
    );
    expect(issues.map((issue) => issue.code)).toEqual([
      "INVALID_HELPER_ARGUMENTS",
      "INVALID_HELPER_ARGUMENTS",
      "INVALID_HELPER_ARGUMENTS",
      "INVALID_HELPER_ARGUMENTS",
    ]);
  });

  it("explains that a variable named like a helper calls the helper", () => {
    const issues = new TemplateVariableValidator().validate(
      "{{#each order.items}}{{date}}{{/each}}",
      variables,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: "INVALID_HELPER_ARGUMENTS",
        message: expect.stringContaining('a variable named "date" must be renamed'),
      }),
    ]);
  });
});
