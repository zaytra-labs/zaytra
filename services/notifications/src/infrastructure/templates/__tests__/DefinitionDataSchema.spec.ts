import { createDefinitionDataContract } from "../DefinitionDataSchema.js";

describe("createDefinitionDataContract", () => {
  const contract = createDefinitionDataContract([
    { path: "order.number", type: "STRING", required: true, description: "Number" },
    { path: "order.placedAt", type: "DATE", required: true, description: "Placed" },
    { path: "order.note", type: "STRING", required: false, description: "Note" },
    { path: "contact.email", type: "EMAIL", required: true, description: "Email" },
    { path: "contact.phone", type: "PHONE", required: false, description: "Phone" },
    {
      path: "order.items",
      type: "ARRAY",
      required: true,
      description: "Items",
      children: [
        { path: "order.items.title", type: "STRING", required: true, description: "Title" },
        { path: "order.items.quantity", type: "NUMBER", required: true, description: "Qty" },
      ],
    },
    { path: "extra.*", type: "STRING", required: false, description: "Free attributes" },
  ]);

  const valid = {
    order: {
      number: "1001",
      placedAt: "2026-12-08T10:00:00.000Z",
      items: [{ title: "Tea", quantity: 2 }],
    },
    contact: { email: "olena@example.com", phone: "+380671234567" },
    extra: { anything: { nested: true } },
  };

  it("accepts data that matches the variables", () => {
    expect(contract.schema.parse(valid)).toEqual(valid);
  });

  it("rejects undeclared paths outside open subtrees (BR-nd6c)", () => {
    expect(contract.schema.safeParse({ ...valid, unknown: 1 }).success).toBe(false);
    expect(
      contract.schema.safeParse({
        ...valid,
        order: { ...valid.order, items: [{ title: "Tea", quantity: 2, sku: "x" }] },
      }).success,
    ).toBe(false);
  });

  it("checks the formats of typed variables", () => {
    expect(
      contract.schema.safeParse({ ...valid, contact: { email: "not-an-email" } }).success,
    ).toBe(false);
    expect(
      contract.schema.safeParse({ ...valid, contact: { email: "a@b.co", phone: "0671234567" } })
        .success,
    ).toBe(false);
    expect(
      contract.schema.safeParse({ ...valid, order: { ...valid.order, placedAt: "yesterday" } })
        .success,
    ).toBe(false);
  });

  it("builds sample data that fills optional variables and two array items", () => {
    expect(contract.sample).toEqual({
      order: {
        number: "number",
        placedAt: "2026-01-15T12:30:00.000Z",
        note: "note",
        items: [
          { title: "title", quantity: 2 },
          { title: "title", quantity: 2 },
        ],
      },
      contact: { email: "olena@example.com", phone: "+14155552671" },
      extra: {},
    });
    expect(contract.schema.safeParse(contract.sample).success).toBe(true);
  });

  it("rejects array children outside the array path", () => {
    expect(() =>
      createDefinitionDataContract([
        {
          path: "items",
          type: "ARRAY",
          required: true,
          description: "Items",
          children: [{ path: "other.title", type: "STRING", required: true, description: "T" }],
        },
      ]),
    ).toThrow(/nested under the array items/u);
  });
});
