import { GraphQLScalarType, Kind, type ObjectValueNode, type ValueNode } from "graphql";

function parseJsonLiteral(ast: ValueNode): unknown {
  switch (ast.kind) {
    case Kind.STRING:
    case Kind.ENUM:
      return ast.value;
    case Kind.INT:
    case Kind.FLOAT:
      return Number(ast.value);
    case Kind.BOOLEAN:
      return ast.value;
    case Kind.NULL:
      return null;
    case Kind.OBJECT:
      return parseJsonObject(ast);
    case Kind.LIST:
      return ast.values.map(parseJsonLiteral);
    case Kind.VARIABLE:
      throw new TypeError("Variables are resolved before JSON literal parsing");
  }
}

function parseJsonObject(ast: ObjectValueNode): Record<string, unknown> {
  return Object.fromEntries(
    ast.fields.map((field) => [field.name.value, parseJsonLiteral(field.value)]),
  );
}

/** Preserve arbitrary JSON values while they cross the federation gateway. */
export const jsonScalar = new GraphQLScalarType<unknown, unknown>({
  name: "JSON",
  description: "A JSON-serializable value.",
  serialize: (value) => value,
  parseValue: (value) => value,
  parseLiteral: parseJsonLiteral,
});
