import { parseGraphqlInfo } from "@zaytra/graphql-resolver";
import { GraphQLScalarType, Kind, type GraphQLResolveInfo, type ValueNode } from "graphql";
import type { ServiceContext } from "../../../context/types.js";
import { ApplicationResolver } from "../../../resolvers/admin/ApplicationResolver.js";
import { ExecutorResolver } from "../../../resolvers/admin/ExecutorResolver.js";
import type { Resolvers } from "../generated/types.js";
import {
  decodeApplicationId,
  decodeExecutorId,
  decodeWorkflowId,
} from "../../../resolvers/admin/globalIds.js";
import { ProjectResolver } from "../../../resolvers/admin/QueryResolver.js";
import { WorkflowResolver } from "../../../resolvers/admin/WorkflowResolver.js";

export const typeResolvers: Partial<Resolvers> = {
  DateTime: new GraphQLScalarType({
    name: "DateTime",
    serialize: (value) => (value instanceof Date ? value.toISOString() : String(value)),
    parseValue: (value) => String(value),
  }),
  BigInt: new GraphQLScalarType({
    name: "BigInt",
    serialize: (value) => String(value),
    parseValue: (value) => String(value),
  }),
  JSON: new GraphQLScalarType({
    name: "JSON",
    serialize: (value) => value,
    parseValue: (value) => value,
    parseLiteral,
  }),
  UserError: { __resolveType: () => "GenericUserError" },
  Node: {
    __resolveType: (value) => {
      if (value instanceof ApplicationResolver) return "DbosApplication";
      if (value instanceof WorkflowResolver) return "DbosWorkflow";
      if (value instanceof ExecutorResolver) return "DbosExecutor";
      return null;
    },
  },
  DbosApplication: {
    __resolveReference: (
      reference: { id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) =>
      ApplicationResolver.load(decodeApplicationId(reference.id), parseGraphqlInfo(info), context),
  },
  DbosWorkflow: {
    __resolveReference: async (
      reference: { id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) => {
      const identity = decodeWorkflowId(reference.id);
      const row = await context.repository.runs.findById(
        identity.applicationId,
        identity.workflowId,
      );
      return row ? WorkflowResolver.load(row.id, parseGraphqlInfo(info), context) : null;
    },
  },
  DbosExecutor: {
    __resolveReference: async (
      reference: { id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) => {
      const identity = decodeExecutorId(reference.id);
      const row = await context.repository.executors.findById(identity.applicationId, identity.id);
      if (
        !row ||
        !(await context.repository.runs.hasExecutorForProject(
          row.applicationId,
          row.executorId,
          context.project.id,
        ))
      )
        return null;
      return ExecutorResolver.load(row.id, parseGraphqlInfo(info), context);
    },
  },
  Project: {
    __resolveReference: (
      reference: { id: string },
      context: ServiceContext,
      info: GraphQLResolveInfo,
    ) => ProjectResolver.load({ id: reference.id }, parseGraphqlInfo(info), context),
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
      return node.values.map(parseLiteral);
    case Kind.OBJECT:
      return Object.fromEntries(
        node.fields.map((field) => [field.name.value, parseLiteral(field.value)]),
      );
    default:
      return undefined;
  }
}
