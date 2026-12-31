import { test } from "node:test";
import { creditReviews } from "../src/domain.js";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { checkoutPlan, settings, evaluate, namespace } from "../src/domain.js";
import { billingReturnUrl, owner, returnAddress } from "../src/api/graphql-admin/owner.js";
import { brokerPlatform, decide, reconcileAccount, type Command } from "../src/platform.js";
import { createBilling } from "../src/billing.js";
import { config, paid, current, policy, org, orgId, versionId } from "./fixture.js";

import type { IAM, Operations } from "@zaytra/broker-contracts";
import { observation } from "../src/platform.js";
import { complete, duringDeletion, remember } from "../src/lifecycle.js";
test("provider namespaces, customer scopes and duplicate prices", () => {
  assert.notEqual(namespace(config), namespace({ ...config, instance: "other" }));
  assert.notEqual(namespace(config), namespace({ ...config, provider: "paddle" }));
  assert.throws(() => settings.parse({ ...config, plans: [...config.plans, config.plans[0]] }));
  assert.throws(() => settings.parse({ ...config, account: "${BILLING_ACCOUNT}" }));
  assert.throws(() =>
    settings.parse({
      ...config,
      plans: [{ ...config.plans[1], price: "${BILLING_CREDITS_PRICE}" }],
    }),
  );
  const ctx = {
    scope: { organizationId: "a" },
    user: { id: "u" },
    adminContext: { isOrganizationOwner: true, user: { id: "u" }, organizationId: "a" },
  };
  assert.equal(owner(ctx as never).org, "a");
  assert.throws(() => owner({ ...ctx, scope: { organizationId: "b" } } as never));
  assert.throws(() =>
    owner({ ...ctx, adminContext: { ...ctx.adminContext, isOrganizationOwner: false } } as never),
  );
});
test("SC-h8d2 returns are limited to the configured origin and initiating workspace", () => {
  const url = billingReturnUrl("https://admin.example.test/wrong?previous=true", "org-2");
  assert.equal(url, "https://admin.example.test/workspace/org-2");
  for (const slug of ["//other.test", "..", "org/another", "org?next=step"]) {
    assert.throws(() => billingReturnUrl(config.returnUrl, slug));
  }
  assert.throws(() => billingReturnUrl(config.returnUrl, undefined));
});

test("SC-c5w3 a product return address must match the configuration exactly", () => {
  const page = "https://app.example.test/settings/billing";
  const c = settings.parse({ ...config, returnUrls: [page] });
  assert.equal(returnAddress(c, page, undefined), page);
  assert.equal(returnAddress(c, null, "shop"), "https://example.test/workspace/shop");
  for (const other of [page + "/", page + "?next=x", "https://other.test/settings/billing", "x"]) {
    assert.throws(() => returnAddress(c, other, "shop"), /RETURN_ADDRESS_NOT_ALLOWED/);
  }
  assert.throws(() => returnAddress(config, page, "shop"), /RETURN_ADDRESS_NOT_ALLOWED/);
  assert.throws(() => settings.parse({ ...config, returnUrls: ["http://app.example.test/"] }));
  assert.ok(settings.parse({ ...config, returnUrl: "http://127.0.0.1:3000/" }));
});

test("SC-u4s9 retired prices are available to accounting only", () => {
  const retired = settings.parse({
    ...config,
    plans: config.plans.map((plan) => ({ ...plan, availableForCheckout: false })),
  });
  assert.equal(checkoutPlan(retired, "pro"), undefined);
  assert.equal(checkoutPlan(retired, "credits"), undefined);
  assert.equal(checkoutPlan(config, "credits")?.kind, "credits");
  const result = evaluate(retired, paid());
  assert.deepEqual(result.review, []);
  assert.equal(result.profile, "v2");
  assert.equal(result.grants[0]?.credits, "10");

  const replacement = { ...config.plans[0]!, price: "new-pro" };
  const plans = [...retired.plans, replacement];
  const updated = settings.parse({ ...config, plans });
  assert.equal(checkoutPlan(updated, "new-pro")?.kind, "subscription");
  assert.equal(checkoutPlan(updated, "pro"), undefined);
  assert.equal(evaluate(updated, paid()).profile, "v2");
  assert.throws(() => settings.parse({ ...config, plans: [...config.plans, replacement] }));
  assert.throws(() =>
    settings.parse({
      ...config,
      plans: [...retired.plans, { ...replacement, profileVersionId: "different" }],
    }),
  );
});

test("all subscriptions and line quantities contribute, cancellation respects period end", () => {
  const data = paid();
  data.subscriptions[0]!.cancelAtEnd = true;
  data.subscriptions.unshift({ ...data.subscriptions[0]!, id: "old", status: "canceled" });
  data.purchases[0]!.lines[0]!.quantity = 2;
  const state = evaluate(config, data);
  assert.equal(state.profile, "v2");
  assert.equal(state.grants[0]!.credits, "20");
  data.subscriptions[1]!.status = "canceled";
  assert.equal(evaluate(config, data).profile, "free");
  data.purchases[0]!.refunds.push({ id: "r", amount: "50" });
  assert.deepEqual(creditReviews(evaluate(config, data).purchaseReviews), ["partial-refund:inv1"]);
  data.purchases[0]!.refunds.push({ id: "r2", amount: "1150" });
  assert.deepEqual(evaluate(config, data).fullRefunds, ["inv1"]);
});
test("detached, inactive and unknown-price accounts cannot mutate platform state", () => {
  const desired = evaluate(config, paid());
  assert.equal(decide({ ...config, platform: "detached" }, "a", "1", desired, current), null);
  assert.equal(decide(config, "a", "1", desired, { ...current, active: false }), null);
  assert.equal(decide(config, "a", "1", { ...desired, review: ["unknown"] }, current), null);
});
test("the adapter accepts IAM and Operations results and retries the original command", async () => {
  const calls: unknown[] = [];
  let lost = true;
  const platform = brokerPlatform(async (name, input) => {
    if (name === "iam.listOrganizationStates") {
      return { items: [org], nextCursor: null } satisfies IAM.ListOrganizationStatesResult;
    }
    if (name === "operations.getEntitlementState") {
      return policy();
    }
    calls.push({ name, input });
    if (lost) {
      lost = false;
      throw Error("timeout");
    }
    if (name === "operations.applyEntitlements") {
      return {
        kind: "assign",
        target: orgId,
        profileVersionId: versionId,
      } satisfies Operations.ApplyEntitlementsResult;
    }
    const active = name === "iam.setHold";
    return {
      source: "BILLING",
      active,
      changed: false,
      generation: 1,
      effectiveSuspended: true,
    } satisfies IAM.HoldResult;
  });
  const result = await platform.observe(orgId);
  assert.deepEqual(result, current);
  const desired = evaluate(config, { ...paid(), overdue: true });
  const first = decide(config, orgId, "2", desired, result)!;
  assert.equal(first.command.name, "iam.setHold");
  assert.ok(!("source" in first.command.input));
  await assert.rejects(platform.send(first.command));
  assert.deepEqual(await platform.send(first.command), { ok: true });
  assert.deepEqual(calls[0], calls[1]);
  const next = decide(config, orgId, "3", desired, { ...current, billingHold: true })!;
  assert.equal(next.command.name, "operations.applyEntitlements");
  assert.deepEqual(await platform.send(next.command), { ok: true });
  const release = decide(config, orgId, "4", evaluate(config, paid()), {
    ...current,
    profile: policy("v2").profile,
    billingHold: true,
  })!;
  assert.equal(release.command.name, "iam.clearHold");
  assert.deepEqual(await platform.send(release.command), { ok: true });
  await assert.rejects(
    brokerPlatform(async () => ({
      source: "OPERATOR",
      active: true,
      generation: 1,
      effectiveSuspended: true,
      changed: true,
    })).send(first.command),
  );
  await assert.rejects(
    brokerPlatform(async () => ({
      kind: "assign",
      target: versionId,
      profileVersionId: versionId,
    })).send(next.command),
  );
  for (const response of [{ state: "PURGED" }, { error: "NOT_FOUND" }]) {
    const receipt = await brokerPlatform(async () => response).send(first.command);
    assert.equal(receipt.ok, false);
  }
});

test("SC-k7y2 a credit pack preserves operator profiles and exceptions", () => {
  const credits = evaluate(config, { ...paid(), subscriptions: [] });
  assert.equal(decide(config, orgId, "1", credits, current), null);
  const state = policy();
  state.profile!.overrides.push({
    key: "iam.members",
    term: { kind: "GAUGE", mode: "HARD", unit: "count", value: 100 },
  });
  const desired = evaluate(config, paid());
  assert.equal(decide(config, orgId, "2", desired, observation(org, state)), null);
  assert.deepEqual(desired.review, ["ASSIGNMENT_REVIEW"]);
});

test("SC-k7y2 a scheduled gate uses the real assignment payload and preserves pending switches", () => {
  const effectiveAt = "2030-01-01T00:00:00Z";
  const overrides = [{ key: "reports.exports", term: { kind: "GATE", value: true } }];
  const c = settings.parse({
    ...config,
    plans: [{ ...config.plans[0], effectiveAt, overrides }, config.plans[1]],
  });
  const desired = evaluate(c, paid());
  const action = decide(c, orgId, "1", desired, current, [], 0)!.command;
  assert.equal(action.name, "operations.applyEntitlements");
  if (action.name !== "operations.applyEntitlements") {
    throw Error("Expected assignment");
  }
  assert.equal(action.input.profileCode, "v2");
  assert.deepEqual(action.input.overrides, overrides);
  assert.equal(action.input.effectiveAt, "2030-01-01T00:00:00.000000Z");
  const scheduled = policy();
  scheduled.profile!.scheduled.push({ profileCode: "other", effectiveAt, overrides: [] });
  assert.equal(decide(c, orgId, "2", desired, observation(org, scheduled), [], 0), null);
  assert.deepEqual(desired.review, ["ASSIGNMENT_REVIEW"]);
  assert.throws(() =>
    settings.parse({ ...config, freeProfileCode: undefined, freeProfileVersionId: "free" }),
  );
});

test("SC-k7y2 wait for installation before releasing a hold", () => {
  const state = policy("v2");
  state.services[0]!.lag = 1;
  assert.equal(
    decide(config, orgId, "1", evaluate(config, paid()), {
      ...observation(org, state),
      billingHold: true,
    }),
    null,
  );
  assert.equal(observation(org, { services: [] }).synchronized, false);
});

test("SC-u2m7 cutoff is inclusive, restore is exclusive and unknown generations require review", () => {
  const state = { ...org, lifecycleGeneration: 2 };
  const history = remember(null, state);
  assert.equal(complete(history, state), false);
  history.requests.r = {
    cutoff: "2026-01-01T00:00:00.000123Z",
    restore: "2026-01-01T00:00:00.000456Z",
  };
  history.generations = [2, 1];
  assert.equal(complete(history, state), true);
  assert.equal(duringDeletion(history, "2026-01-01T00:00:00.000122Z"), false);
  assert.equal(duringDeletion(history, "2026-01-01T00:00:00.000123Z"), true);
  assert.equal(duringDeletion(history, "2026-01-01T00:00:00.000456Z"), false);
});

test("SC-k7y2 a suspended account can release only the billing layer", async () => {
  const held: IAM.OrganizationState = {
    ...org,
    effectiveState: "SUSPENDED",
    effectiveSuspended: true,
    holds: (["BILLING", "OPERATOR"] as const).map((source) => ({
      source,
      active: true,
      reason: "test",
      generation: 1,
      changedAt: "2026-01-01T00:00:00Z",
    })),
  };
  const state = observation(held, policy("v2"));
  const decision = decide(config, orgId, "9", evaluate(config, paid()), state)!;
  assert.equal(decision.command.name, "iam.clearHold");
  assert.ok(!("source" in decision.command.input));
  const result = await brokerPlatform(
    async () =>
      ({
        source: "BILLING",
        active: false,
        generation: 2,
        changed: true,
        effectiveSuspended: true,
      }) satisfies IAM.HoldResult,
  ).send(decision.command);
  assert.deepEqual(result, { ok: true });
});

test("SC-j3r7 replay the lost profile receipt and observe the new debt before release", async () => {
  const commands: Command[] = [];
  const held = { ...current, billingHold: true };
  const first = decide(config, "a", "1", evaluate(config, paid()), held)!;
  assert.equal(first.refresh, true);
  await assert.rejects(
    reconcileAccount(
      null,
      async () => first,
      async (command) => {
        commands.push(command);
        throw Error("Lost response");
      },
    ),
    /Lost response/,
  );
  const profileApplied = { ...held, profile: policy("v2").profile };
  await reconcileAccount(
    first.command,
    async () => {
      assert.deepEqual(commands, [first.command, first.command]);
      return decide(
        config,
        "a",
        "2",
        evaluate(config, { ...paid(), overdue: true }),
        profileApplied,
      );
    },
    async (command) => {
      commands.push(command);
    },
  );
  assert.deepEqual(
    commands.map((c) => c.name),
    ["operations.applyEntitlements", "operations.applyEntitlements"],
  );
});

test("a successful profile change also requires a fresh observation before clearHold", async () => {
  for (const overdue of [true, false]) {
    const calls: string[] = [];
    let updated = false;
    await reconcileAccount(
      null,
      async () => {
        calls.push("read");
        return decide(
          config,
          "org",
          String(calls.length),
          evaluate(config, {
            ...paid(),
            overdue: updated && overdue,
          }),
          { ...current, billingHold: true, profile: policy(updated ? "v2" : "free").profile },
        );
      },
      async (command) => {
        calls.push(command.name);
        updated = true;
      },
    );
    assert.deepEqual(calls, [
      "read",
      "operations.applyEntitlements",
      "read",
      ...(overdue ? [] : ["iam.clearHold"]),
    ]);
  }
});

for (const provider of ["stripe", "paddle"] as const) {
  test(provider + " accepts signed raw events and rejects changed bytes", async () => {
    const secret = "fixture-only";
    const b = createBilling(
      { ...config, provider, platform: "detached" },
      {
        BILLING_API_KEY: "sk_test_fixture",
        BILLING_WEBHOOK_SECRET: secret,
        BILLING_PADDLE_CLIENT_TOKEN: provider === "paddle" ? "test_fixture" : undefined,
      },
      async () => assert.fail("Unexpected platform call"),
    );
    assert.equal(b.platform, null);
    assert.equal(b.provider.webhookContentType, "application/json");
    const stripe = provider === "stripe";
    const timePaid = Math.floor(Date.now() / 1000);
    const body = Buffer.from(
      JSON.stringify(
        stripe
          ? {
              id: "evt1",
              type: "invoice.paid",
              livemode: false,
              data: {
                object: {
                  customer: "customer",
                  status_transitions: { paid_at: timePaid },
                  lines: { data: [] },
                },
              },
            }
          : {
              event_id: "evt1",
              event_type: "subscription.canceled",
              occurred_at: new Date().toISOString(),
              data: {
                id: "sub",
                customer_id: "customer",
                items: [],
                currency_code: "USD",
                status: "canceled",
                billing_cycle: { frequency: 1, interval: "month" },
                created_at: new Date().toISOString(),
              },
            },
      ),
    );
    const time = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", secret)
      .update(String(time) + (stripe ? "." : ":"))
      .update(body)
      .digest("hex");
    const header = stripe ? "t=" + time + ",v1=" + sig : "ts=" + time + ";h1=" + sig;
    const headers = { [provider + "-signature"]: header };
    const delivery = await b.provider.verify(body, headers);
    assert.equal(delivery.event?.customer, "customer");
    assert.equal(delivery.status, stripe ? 204 : 200);
    await assert.rejects(b.provider.verify(Buffer.concat([body, Buffer.from(" ")]), headers));
    await assert.rejects(b.provider.verify(body, {}), /Missing \w+-signature/);
  });
}

test("a configuration can select only a known provider", () => {
  for (const provider of ["other", "constructor"]) {
    assert.throws(
      () => createBilling({ ...config, provider }, {}, async () => assert.fail("Unexpected call")),
      new RegExp("Unknown payment provider " + provider),
    );
  }
});
