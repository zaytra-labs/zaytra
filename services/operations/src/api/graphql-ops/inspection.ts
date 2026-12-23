import type { OperatorContext } from "@zaytra/request-context";
import { encodeGlobalIdByType, parseGlobalId } from "@zaytra/graphql-global-id";
import type { Kernel } from "../../kernel/Kernel.js";
import { OperationsDenied, SignInRequired } from "../endpoint.js";

type Identified = { id: string };
const runKey = (id: string) => encodeGlobalIdByType(id, "WorkflowRun");
function runId(raw: string) {
  const id = parseGlobalId(raw);
  if (id.typeName !== "WorkflowRun") {
    throw Error("Invalid run");
  }
  return id.id;
}

export function inspectionQueries(kernel: Kernel) {
  function permit(operator: OperatorContext, capability: string) {
    if (operator.target || !operator.capabilities.includes(capability)) {
      throw new OperationsDenied(capability);
    }
  }
  const read = async <T>(
    operator: OperatorContext,
    action: "topology" | "executors" | "dependencyHealth" | "runs" | "auditedPayload",
    args?: Record<string, unknown>,
  ) => {
    const capability = action === "auditedPayload" ? "workflows:disclose" : "health:read";
    permit(operator, capability);
    try {
      return await kernel.broker.call<T>("workflow-control." + action, { operator, args });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === "OPERATOR_ACCESS_DENIED" ||
          ("code" in error && error.code === "OPERATOR_ACCESS_DENIED"))
      ) {
        throw new OperationsDenied(capability);
      }
      throw error;
    }
  };

  return {
    topology: (_: unknown, __: unknown, ctx: OperatorContext) => read(ctx, "topology"),
    dependencyHealth: (_: unknown, __: unknown, ctx: OperatorContext) =>
      read(ctx, "dependencyHealth"),
    async executors(_: unknown, __: unknown, ctx: OperatorContext) {
      return (await read<Identified[]>(ctx, "executors")).map((item) => ({
        ...item,
        id: encodeGlobalIdByType(item.id, "WorkflowExecutor"),
      }));
    },
    async runs(
      _: unknown,
      args: { id?: string; cursor?: string; limit?: number; operation?: string; status?: string },
      ctx: OperatorContext,
    ) {
      permit(ctx, "health:read");
      const result = await read<{ items: Identified[]; nextCursor: string | null }>(ctx, "runs", {
        id: args.id == null ? undefined : runId(args.id),
        cursor: args.cursor == null ? undefined : runId(args.cursor),
        limit: args.limit ?? undefined,
        operation: args.operation ?? undefined,
        status: args.status ?? undefined,
      });
      return {
        items: result.items.map((item) => ({ ...item, id: runKey(item.id) })),
        nextCursor: result.nextCursor && runKey(result.nextCursor),
      };
    },
    async auditedPayload(
      _: unknown,
      { id, reason }: { id: string; reason: string },
      ctx: OperatorContext,
    ) {
      permit(ctx, "workflows:disclose");
      if (!ctx.freshSignIn) {
        throw new SignInRequired();
      }
      const result = await read<Identified | null>(ctx, "auditedPayload", {
        id: runId(id),
        reason,
      });
      return result && { ...result, id: runKey(result.id) };
    },
  };
}
