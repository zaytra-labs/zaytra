import { GraphQLScalarType, Kind, type DocumentNode } from "graphql";
import { instant } from "@zaytra/drizzle-query/time";

// Only shorten responses. Resolvers, filter identities and cursor keys keep the exact instant.
function milliseconds(canonical: string) {
  return canonical.slice(0, 23) + "Z";
}

/** Format an explicit timestamp field on a legacy String surface. */
export function apiTimestamp(value: string): string;
export function apiTimestamp(value: string | null | undefined): string | null;
export function apiTimestamp(value: string | null | undefined) {
  return value == null ? null : milliseconds(instant(value));
}

export function timestampFields(...fields: string[]) {
  return Object.fromEntries(
    fields.map((field) => [
      field,
      (row: Record<string, string | null>) => apiTimestamp(row[field]),
    ]),
  );
}

const dateTime = new GraphQLScalarType({
  name: "DateTime",
  parseValue: instant,
  parseLiteral(node) {
    if (node.kind !== Kind.STRING) {
      throw new TypeError("DateTime requires a string literal");
    }
    return instant(node.value);
  },
  serialize(value) {
    const canonical = instant(value);
    const result = milliseconds(canonical);
    if (value !== canonical && value !== result) {
      throw new TypeError("DateTime requires a canonical UTC result");
    }
    return result;
  },
});

/** Register only on surfaces declaring DateTime. Reject accidental coercion overrides. */
export function withTemporalScalars<T extends Record<string, unknown>>(
  documents: readonly DocumentNode[],
  resolvers: T,
) {
  const declared = documents.some((doc) =>
    doc.definitions.some(
      (definition) =>
        definition.kind === Kind.SCALAR_TYPE_DEFINITION && definition.name.value === "DateTime",
    ),
  );
  const shared: Record<string, GraphQLScalarType> = {};
  if (declared) {
    if ("DateTime" in resolvers && resolvers.DateTime !== dateTime) {
      throw new Error("Conflicting scalar resolver: DateTime");
    }
    shared.DateTime = dateTime;
  }
  return { ...resolvers, ...shared };
}
