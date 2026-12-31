import { GraphQLScalarType, Kind, type DocumentNode } from "graphql";
import { instant, localDateTime, calendarDate } from "@zaytra/drizzle-query/time";

function scalar(name: string, parse: (value: unknown) => string) {
  return new GraphQLScalarType({
    name,
    parseValue: parse,
    parseLiteral(node) {
      if (node.kind !== Kind.STRING) {
        throw new TypeError(name + " requires a string literal");
      }
      return parse(node.value);
    },
    serialize(value) {
      const canonical = parse(value);
      if (value !== canonical) {
        throw new TypeError(name + " requires a canonical result");
      }
      return canonical;
    },
  });
}
const scalars = [
  scalar("DateTime", instant),
  scalar("CalendarDate", calendarDate),
  scalar("LocalDateTime", localDateTime),
];

/** Register only scalars present on this surface. Reject accidental coercion overrides. */
export function withTemporalScalars<T extends Record<string, unknown>>(
  documents: readonly DocumentNode[],
  resolvers: T,
) {
  const names = new Set(
    documents.flatMap((doc) =>
      doc.definitions.flatMap((definition) =>
        definition.kind === Kind.SCALAR_TYPE_DEFINITION ? [definition.name.value] : [],
      ),
    ),
  );
  const shared: Record<string, GraphQLScalarType> = {};
  for (const type of scalars) {
    if (!names.has(type.name)) {
      continue;
    }
    if (type.name in resolvers && resolvers[type.name] !== type) {
      throw new Error("Conflicting scalar resolver: " + type.name);
    }
    shared[type.name] = type;
  }
  return { ...resolvers, ...shared };
}
