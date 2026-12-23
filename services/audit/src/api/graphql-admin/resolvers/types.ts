import { parseGraphqlInfo } from "@zaytra/graphql-resolver";
import { GraphQLScalarType, Kind, type GraphQLResolveInfo, type ValueNode } from "graphql";
import type { ServiceContext } from "../../../context/types.js";
import {
  AuditEntryResolver,
  OrganizationEntryResolver,
} from "../../../resolvers/admin/AuditEntryResolver.js";
import { AuditCommentResolver } from "../../../resolvers/admin/AuditCommentResolver.js";
import type { Resolvers } from "../generated/types.js";
import {
  decodeAuditCommentId,
  decodeAuditEntryId,
} from "../../../repositories/global-id-where-mappers.js";

function resolveAuditNodeType(value: unknown): "AuditEntry" | "AuditComment" | null {
  if (!value || (typeof value !== "object" && typeof value !== "function")) {
    return null;
  }
  if (value instanceof AuditEntryResolver || value instanceof OrganizationEntryResolver) {
    return "AuditEntry";
  }
  if (value instanceof AuditCommentResolver) {
    return "AuditComment";
  }

  const record = value as Record<string, unknown>;
  if (record.__typename === "AuditEntry" || record.__typename === "AuditComment") {
    return record.__typename;
  }
  if ("command" in record) {
    return "AuditEntry";
  }
  if ("message" in record) {
    return "AuditComment";
  }
  return null;
}

export const typeResolvers: Partial<Resolvers> = {
  DateTime: new GraphQLScalarType({
    name: "DateTime",
    serialize: (value) => (value instanceof Date ? value.toISOString() : String(value)),
    parseValue: (value) => String(value),
  }),
  JSON: new GraphQLScalarType({
    name: "JSON",
    serialize: (value) => value,
    parseValue: (value) => value,
    parseLiteral: (node) => parseLiteral(node),
  }),
  Node: {
    __resolveType: resolveAuditNodeType,
  },
  AuditActivityItem: {
    __resolveType: resolveAuditNodeType,
  },
  UserError: {
    __resolveType: () => "GenericUserError",
  },
  AuditEntry: {
    __resolveReference: (
      reference: { __typename: "AuditEntry"; id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) => {
      const { scope, eventId } = decodeAuditEntryId(reference.id);
      if (scope === "PROJECT" && !context.hasProject) {
        return null;
      }
      const resolver = scope === "PROJECT" ? AuditEntryResolver : OrganizationEntryResolver;
      return resolver.load(eventId, parseGraphqlInfo(info), context);
    },
  },
  AuditComment: {
    __resolveReference: (
      reference: { __typename: "AuditComment"; id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) =>
      AuditCommentResolver.load(
        decodeAuditCommentId(reference.id),
        parseGraphqlInfo(info),
        context,
      ),
  },
};

function parseLiteral(node: ValueNode): unknown {
  switch (node.kind) {
    case Kind.STRING:
    case Kind.ENUM:
      return node.value;
    case Kind.INT:
      return Number.parseInt(node.value, 10);
    case Kind.FLOAT:
      return Number.parseFloat(node.value);
    case Kind.BOOLEAN:
      return node.value;
    case Kind.NULL:
      return null;
    case Kind.LIST:
      return node.values.map((value) => parseLiteral(value));
    case Kind.OBJECT:
      return Object.fromEntries(
        node.fields.map((field) => [field.name.value, parseLiteral(field.value)]),
      );
    default:
      return undefined;
  }
}
