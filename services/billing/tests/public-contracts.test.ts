import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildSchema, getOperationAST, Kind, parse, validate } from "graphql";
import { bindSurfaceTest } from "../../../scripts/test-results/surface.js";
import { connect } from "../src/schedules/Refresh.js";
import type { Billing } from "../src/billing.js";

const zaytraTest = bindSurfaceTest(test);
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const admin = buildSchema(
  read("../src/api/graphql-admin/schema/billing.graphql").replace(/^extend schema @link.*$/m, ""),
);
const ops = buildSchema(read("../src/api/graphql-ops/schema/billing.graphql"));
const account = parse(read("../../../admin/src/domains/billing/graphql/account.graphql"));
// Product pages call these operations. The Admin view uses the provider portal instead.
const product = parse(`
  query PendingCheckout {
    billingPendingCheckout { requestId price quantity createdAt session { url checkoutId } }
  }
  query Debts { billingDebts { id amount currency createdAt url } }
  query Invoice($purchaseId: ID!) { billingInvoice(purchaseId: $purchaseId) }
  mutation ChangePlan($price: String, $requestId: ID!) {
    billingPlanChange(price: $price, requestId: $requestId) { status effectiveAt url }
  }
  query Scheduled { billingAccount { subscriptions { scheduled { price at canKeep } } } }
  mutation KeepPlan($requestId: ID!) { billingPlanKeep(requestId: $requestId) }
`);
const operator = parse(
  [...read("../../../admin/src/domains/billing/operator.tsx").matchAll(/gql`([^`]+)`/g)]
    .map((match) => match[1])
    .join("\n"),
);

for (const [surface, operation] of Object.entries({
  "Query.billingAccount": "BillingOverview",
  "Query.billingCheckoutResult": "BillingCheckoutResult",
  "Query.billingPricing": "BillingPricing",
  "Mutation.billingCheckout": "StartBillingCheckout",
  "Mutation.billingPortal": "OpenBillingPortal",
  "Mutation.billingRefresh": "RefreshBilling",
  "Query.billingPendingCheckout": "PendingCheckout",
  "Query.billingDebts": "Debts",
  "Query.billingInvoice": "Invoice",
  "Mutation.billingPlanChange": "ChangePlan",
  "Mutation.billingPlanKeep": "KeepPlan",
  "ops:Query.operatorBillingAccount": "BillingOperatorAccount",
  "ops:Mutation.billingReconcile": "RequestBillingSync",
})) {
  zaytraTest({ surface: surface, title: operation }, () => {
    const isOps = surface.startsWith("ops:");
    const definition = isOps
      ? getOperationAST(operator, operation)
      : (getOperationAST(account, operation) ?? getOperationAST(product, operation));
    assert.ok(definition, "Missing client operation " + operation);
    const [root, field] = surface.replace(/^ops:/, "").split(".");
    assert.equal(definition.operation, root.toLowerCase());
    const selection = definition.selectionSet.selections[0];
    assert.ok(selection?.kind === Kind.FIELD);
    assert.equal(selection.name.value, field);
    assert.deepEqual(
      validate(isOps ? ops : admin, { kind: Kind.DOCUMENT, definitions: [definition] }),
      [],
    );
  });
}

zaytraTest(
  {
    surface: "schedule:billing.refresh",
    title: "waits for intake readiness and starts the scoped refresh",
  },
  async () => {
    let ready = false;
    const calls: unknown[][] = [];
    const broker = {
      async call(action: string) {
        assert.equal(action, "billing.intakeReady");
        return ready;
      },
      async startWorkflow(...args: unknown[]) {
        calls.push(args);
      },
    } as unknown as Parameters<typeof connect>[0];
    const billing = { scope: "test-merchant", platform: {} } as Billing;
    await connect(broker, billing);
    assert.equal(calls.length, 0);
    ready = true;
    const start = Date.now();
    await connect(broker, billing);
    const end = Date.now();
    const refresh = calls[0];
    assert.ok(refresh, "Expected a billing refresh workflow");
    const { bucket } = refresh[1] as { bucket: string };
    assert.ok([start, end].some((time) => String(Math.floor(time / 900000)) === bucket));
    const input = { bucket, scope: billing.scope, broker: true };
    assert.deepEqual(calls, [
      [
        "billing.refreshGlobal",
        input,
        {
          source: "content",
          operation: "refresh",
          resourceId: billing.scope,
          content: input,
          onFailed: "restart",
        },
      ],
    ]);
  },
);
