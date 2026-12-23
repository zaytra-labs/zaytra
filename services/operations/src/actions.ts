import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerActions,
  Action,
  KernelError,
  toOperationError,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { Kernel, assignment, type Request } from "./kernel/Kernel.js";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getServiceConfig, type Snapshot } from "@zaytra/service-config";
import type { ApplyEntitlementsResult } from "./workflows/apply-entitlements/dto/index.js";
import {
  assignmentIdentity,
  publishedAssignment,
  terminalAssignment,
} from "./kernel/AssignmentReceipts.js";

// Only definitive assignment rejections can cross the service boundary as domain codes.
// A transport timeout or failed publication is still an unresolved command for the caller.
const assignmentDenials = new Set([
  "IDEMPOTENCY_CONFLICT",
  "FORBIDDEN",
  "INVALID_TARGET",
  "UNKNOWN_PROFILE",
  "INVALID_OVERRIDE",
  "PENDING_CHANGE_CONFLICT",
  "VALUE_ABOVE_CEILING",
  "INVALID_INPUT",
  "INVALID_EFFECTIVE_INTERVAL",
  "MISSING_CURRENT_ASSIGNMENT",
  "PROVISION_CONFLICT",
  "INVALID_LIMIT",
]);

function integrationCaller(ctx: BrokerCallContext) {
  const services = getServiceConfig("operations").service.integrations;
  return (
    !ctx.app &&
    !ctx.eventHandler &&
    !ctx.adminContext &&
    ctx.caller.kind === "action" &&
    Array.isArray(services) &&
    services.includes(ctx.caller.service)
  );
}

export async function submit(kernel: Kernel, request: Request) {
  if (!request.operator && request.change.kind === "assign") {
    const stored = await publishedAssignment(kernel, request);
    if (stored) {
      return stored;
    }
    return kernel.broker.runWorkflow<ApplyEntitlementsResult, Request>(
      "operations.dispatchAssignmentGlobal",
      request,
      assignmentIdentity(request),
    );
  }
  if (request.change.kind === "assign" && (await terminalAssignment(kernel, request))) {
    return { state: "PURGED" as const };
  }
  const { change: c } = request;
  let group = "entitlement";
  if (c.kind === "settings") {
    group = "settings";
  } else if (c.kind === "publish" || c.kind === "draft") {
    group = "profile";
  }
  const root = group === "entitlement" ? c.target : kernel.instance;
  return kernel.broker.runWorkflow<ApplyEntitlementsResult, Request>(
    "operations.applyEntitlements",
    request,
    assignmentIdentity(request),
    {
      queueName: "aggregate_mutations",
      enqueueOptions: {
        queuePartitionKey: root + ":" + group + ":" + (group === "settings" ? root : c.target),
      },
    },
  );
}
export function reconcile(broker: ServiceBroker, id: string) {
  return broker.startWorkflow(
    "operations.reconcileGlobal",
    {},
    { source: "content", operation: "reconcileGlobal", resourceId: id, content: { id } },
  );
}
@Injectable()
export class OperationsActions extends BrokerActions {
  constructor(
    @InjectBroker("operations") broker: ServiceBroker,
    @Inject(Kernel) readonly kernel: Kernel,
  ) {
    super(broker);
  }
  private allowed(ctx: BrokerCallContext) {
    if (
      ctx.app ||
      ctx.eventHandler ||
      ctx.adminContext ||
      ctx.caller.kind !== "action" ||
      !this.kernel.config.integrations.includes(ctx.caller.service)
    ) {
      throw Error("FORBIDDEN");
    }
    return ctx.caller.service;
  }
  @Action("getEntitlementState", { readOnly: true, allowCaller: integrationCaller })
  state(input: { organizationId: string }, ctx: BrokerCallContext) {
    this.allowed(ctx);
    return this.kernel.state(z.uuid().parse(input.organizationId));
  }
  @Action("applyEntitlements", { allowCaller: integrationCaller })
  async apply(input: unknown, ctx: BrokerCallContext) {
    const principal = this.allowed(ctx);
    const parsed = assignment.safeParse(input);
    if (!parsed.success) {
      throw new KernelError("Invalid entitlement assignment", "INVALID_INPUT");
    }
    const { organizationId, ...change } = parsed.data;
    const result = await submit(this.kernel, {
      principal,
      change: { ...change, kind: "assign", target: organizationId },
    }).catch((error: unknown) => {
      const failure = toOperationError(error);
      if (
        failure.retryable ||
        (error && typeof error === "object" && "outcome" in error && error.outcome === "unknown")
      ) {
        throw error;
      }
      const code =
        failure.code ??
        (failure.message.startsWith("INVALID_LIMIT: ") ? "INVALID_LIMIT" : undefined);
      if (!code || !assignmentDenials.has(code)) {
        throw error;
      }
      throw new KernelError(code, code);
    });
    if ("state" in result) {
      return result;
    }
    if (result.kind !== "assign" || !result.profileVersionId) {
      throw Error("INVALID_ASSIGNMENT_RESULT");
    }
    return {
      kind: "assign" as const,
      target: result.target,
      profileVersionId: result.profileVersionId,
    };
  }
  @Action("instancePolicy", { readOnly: true })
  async policy(_: unknown, ctx: BrokerCallContext) {
    if (ctx.app || ctx.caller.kind !== "action" || ctx.caller.service !== "iam") {
      throw Error("FORBIDDEN");
    }
    return (
      await this.kernel.db.execute<{ desired: Snapshot }>(
        sql`select desired from operations.snapshot where scope='instance' and service='iam' and target=${this.kernel.instance}`,
      )
    ).rows[0]?.desired;
  }
}
