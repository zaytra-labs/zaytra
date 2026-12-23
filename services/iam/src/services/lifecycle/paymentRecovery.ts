import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { collectContributions } from "@zaytra/service-config";
import { loadAdminExtensions } from "@zaytra/service-config/platform";
import { GlobalIdEntity, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { recoveryOrganizations } from "../../repositories/lifecycle/billing.js";
import { organizationGlobalId } from "../../resolvers/admin/organizationGlobalId.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { billingService } from "./contracts.js";

const organizationId = z
  .string()
  .max(512)
  .transform((value, ctx) => {
    try {
      return z.uuid().parse(organizationGlobalId(value, GlobalIdEntity.Organization));
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid organization" });
      return z.NEVER;
    }
  });
export const recoveryOperation = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("list") }),
  z.strictObject({ operation: z.literal("balance"), organizationId }),
  z.strictObject({ operation: z.literal("payment"), organizationId, commandKey: z.uuid() }),
]);
export const recoveryRequest = z.strictObject({
  operation: z.enum(["balance", "payment"]),
  proof: z.string().min(1).max(8192),
});

const balance = z.strictObject({
  amountMinor: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const payment = z.strictObject({
  purpose: z.literal("payment"),
  url: z
    .url()
    .max(2048)
    .refine((value) => {
      const url = new URL(value);
      return (
        !url.username &&
        !url.password &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      );
    }),
});

type Account = Extract<WorkflowAuthorizationContext, { kind: "account" }>;
interface Binding {
  auth: Account;
  service: string;
  instance: string;
  operation: "balance" | "payment";
  organizationId: string;
  commandKey?: string;
  expiresAt: number;
}

function signature(key: string, data: string) {
  if (Buffer.byteLength(key) < 32) {
    throw Error("Missing gateway key");
  }
  return createHmac("sha256", key)
    .update("zaytra.payment-recovery.v1." + data)
    .digest();
}

function handlers(kernel: Kernel) {
  const service = billingService();
  if (!service) {
    return;
  }
  const modules = loadAdminExtensions().filter(
    ({ owner, extension }) =>
      owner.kind === "service" && owner.code === service && extension.billingRecovery,
  );
  const declarations = collectContributions("adminUi")
    .filter((entry) => entry.service === service)
    .flatMap(({ value }) => value.filter(({ extension }) => extension.billingRecovery));
  const sources = [...modules, ...declarations];
  if (sources.length !== 1) {
    return;
  }
  const actions = sources[0]!.extension.billingRecovery!;
  const broker = kernel.getServices().broker;
  if (
    !broker.hasAction(service + "." + actions.balance) ||
    !broker.hasAction(service + "." + actions.payment)
  ) {
    return;
  }
  return { service, actions, broker };
}

export class RecoveryDenied extends Error {}

/** Called only by the authenticated gateway, with a freshly validated Admin account. */
export async function recoverPayment(
  kernel: Kernel,
  key: string,
  auth: Account,
  input: z.output<typeof recoveryOperation>,
) {
  let handler: ReturnType<typeof handlers>;
  try {
    handler = handlers(kernel);
  } catch (error) {
    // Optional discovery must not take down the workspace when a remote
    // runtime has not published its manifest. Payment calls still fail closed.
    if (
      input.operation === "list" &&
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "BROKER_MANIFEST_UNAVAILABLE"
    ) {
      return { organizations: [] };
    }
    throw error;
  }
  if (!handler) {
    if (input.operation === "list") {
      return { organizations: [] };
    }
    throw new RecoveryDenied();
  }
  const eligible = await recoveryOrganizations(
    kernel.repository.txManager.getConnection(),
    auth.subject,
    input.operation === "list" ? undefined : input.organizationId,
  );
  if (input.operation === "list") {
    return {
      organizations: eligible.map(({ id, name }) => ({
        id: encodeGlobalIdByType(id, GlobalIdEntity.Organization),
        name,
      })),
    };
  }
  if (!eligible.length) {
    throw new RecoveryDenied();
  }
  const { operation, organizationId } = input;
  const binding: Binding = {
    auth,
    organizationId,
    operation,
    service: handler.service,
    instance: kernel.workflow.instanceId,
    expiresAt: Math.min(auth.grant.expiresAt, Date.now() + 15_000),
    ...(operation === "payment" ? { commandKey: input.commandKey } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(binding)).toString("base64url");
  const proof = encoded + "." + signature(key, encoded).toString("base64url");
  const result = await handler.broker.call(handler.service + "." + handler.actions[operation], {
    proof,
    operation,
  });
  // Close the view even if a hold or ownership changed during a provider request.
  if (!(await authorizeRecovery(kernel, key, handler.service, { proof, operation }))) {
    throw new RecoveryDenied();
  }
  return operation === "balance" ? balance.parse(result) : payment.parse(result);
}

/** The provider adapter must ask IAM on every call, including direct broker requests. */
export async function authorizeRecovery(
  kernel: Kernel,
  key: string,
  service: string,
  request: z.output<typeof recoveryRequest>,
) {
  const [data, mac, extra] = request.proof.split(".");
  if (!data || !mac || extra !== undefined) {
    return null;
  }
  const bytes = Buffer.from(mac, "base64url");
  if (bytes.length !== 32 || !timingSafeEqual(bytes, signature(key, data))) {
    return null;
  }
  const binding = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Binding;
  const { auth, organizationId, operation, commandKey } = binding;
  if (
    binding.service !== service ||
    service !== handlers(kernel)?.service ||
    binding.instance !== kernel.workflow.instanceId ||
    operation !== request.operation ||
    auth.kind !== "account" ||
    auth.mode !== "TENANT" ||
    !(binding.expiresAt > Date.now()) ||
    !(await kernel.applicationTokenValidation.verifyWorkflowGrant(auth))
  ) {
    return null;
  }
  const rows = await recoveryOrganizations(
    kernel.repository.txManager.getConnection(),
    auth.subject,
    organizationId,
  );
  return rows.length ? { organizationId, ownerUserId: auth.subject, commandKey } : null;
}
