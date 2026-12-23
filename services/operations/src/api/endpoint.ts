import { randomUUID } from "node:crypto";
import {
  requireOperatorContext,
  OPERATOR_CONTEXT_HEADER,
  type OperatorContext,
  type AdminContextClaims,
} from "@zaytra/request-context";
import { BrokerTransportError, type ServiceBroker } from "@zaytra/service-runtime";
import type { FastifyInstance } from "fastify";
import { graphql, type GraphQLSchema } from "graphql";
import { z } from "zod";

export class OperationsDenied extends Error {
  constructor(readonly capability: string) {
    super("OPERATOR_ACCESS_DENIED");
  }
}

/** The operator must confirm who they are before protected data is disclosed. */
export class SignInRequired extends Error {
  constructor() {
    super("REAUTHENTICATION_REQUIRED");
  }
}

const operation = z.strictObject({
  query: z.string().min(1).max(8192),
  variables: z.record(z.string(), z.unknown()).optional(),
  operationName: z.string().min(1).max(128).optional(),
});
const adminOperation = z.object({
  query: z.string().min(1).max(16384),
  variables: z.record(z.string(), z.unknown()).nullish(),
  operationName: z.string().nullish(),
});

async function recordDenied(
  broker: Pick<ServiceBroker, "call">,
  operator: OperatorContext,
  target: string,
) {
  const input = {
    actionId: randomUUID(),
    actorId: operator.subject,
    role: operator.role,
    roleEpoch: operator.roleEpoch,
    action: "operations.accessDenied",
    target,
    reason: "Operator capability denied",
    result: "DENIED",
  };
  const record = async () => {
    const receipt = await broker.call<{ actionId: string }>("audit.recordPlatformAction", input);
    if (receipt?.actionId !== input.actionId) {
      throw Error("Unconfirmed audit action");
    }
  };
  try {
    await record();
  } catch (error) {
    if (!(error instanceof BrokerTransportError)) {
      throw error;
    }
    await record();
  }
}

export function registerEndpoint(
  app: FastifyInstance,
  schema: GraphQLSchema,
  broker: Pick<ServiceBroker, "call">,
  isOps: boolean,
) {
  app.post(isOps ? "/internal/ops/graphql" : "/graphql", async (req, reply) => {
    reply.header("cache-control", "no-store");
    const parsed = (isOps ? operation : adminOperation).safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send();
    }
    const body = parsed.data;
    let operator: OperatorContext | undefined;
    if (isOps) {
      try {
        operator = await requireOperatorContext(
          req.headers[OPERATOR_CONTEXT_HEADER],
          "operations",
          body,
          (proof) => broker.call<OperatorContext | null>("iam.resolveOperatorContext", proof),
        );
      } catch (error) {
        return reply
          .code(error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED" ? 403 : 503)
          .send();
      }
    }
    const contextValue = operator ?? (req as { adminContext?: AdminContextClaims }).adminContext;
    if (!contextValue) {
      return reply.code(403).send();
    }
    const result = await graphql({
      schema,
      contextValue,
      source: body.query,
      operationName: body.operationName,
      variableValues: body.variables,
    });
    if (!result.errors) {
      return result;
    }
    if (operator) {
      const denied = new Set(
        result.errors.flatMap((e) =>
          e.originalError instanceof OperationsDenied ? [e.originalError.capability] : [],
        ),
      );
      if (denied.size) {
        try {
          for (const target of denied) {
            await recordDenied(broker, operator, target);
          }
        } catch {
          return reply.code(503).send({ errors: [{ message: "Audit delivery failed" }] });
        }
        return reply.code(403).send({ errors: [{ message: "Operation rejected" }] });
      }
      if (result.errors.some((e) => e.originalError instanceof SignInRequired)) {
        const code = "REAUTHENTICATION_REQUIRED";
        return reply
          .code(403)
          .send({ data: null, errors: [{ message: code, extensions: { code } }] });
      }
    }
    // Never forward resolver or driver diagnostics to the shell.
    return { errors: [{ message: "Operation rejected" }] };
  });
}
