import { test } from "node:test";
import assert from "node:assert/strict";
import type { IAM, Operations } from "zaytra/broker";
import type {
  Account,
  Charge,
  Command,
  Customer,
  Fact,
  Notice,
  Receipt,
} from "../services/billing/src/contracts.js";
import { classify, decide, observe, type Inputs } from "../services/billing/src/decisions.js";
import { reconcile, type Steps } from "../services/billing/src/reconcile.js";

const target = { instance: "east", org: "one" };
const cutoff = "2026-03-19T23:50:00.000500Z";
const restored = "2026-03-20T00:10:00.000001Z";
const now = Date.parse("2026-03-20T01:00:00Z");
const paid: Charge = {
  id: "charge",
  subscriptionId: "subscription",
  price: "monthly",
  amountMinor: 2900,
  status: "paid",
  chargedAt: "2026-03-20T00:00:00Z",
  through: "2026-04-20T00:00:00Z",
};

function platform<T extends Fact["eventType"]>(
  eventType: T,
  payload: Omit<Extract<Fact, { eventType: T }>["payload"], "organizationId">,
  id = eventType as string,
): Notice {
  return {
    ...target,
    id,
    source: "platform",
    event: {
      eventType,
      payload: { ...payload, organizationId: target.org },
    } as Fact,
  };
}
const removal = platform("organization.deletionRequested", {
  requestId: "a",
  lifecycleGeneration: 1,
  cutoffAt: cutoff,
  ownerUserId: "owner",
  purgeDeadlineAt: "2026-04-19T23:50:00Z",
});
const restore = platform("organization.restored", {
  requestId: "a",
  lifecycleGeneration: 2,
  restoredAt: restored,
});
const activation = platform("organization.activated", {
  ownerUserId: "owner",
  handle: "one",
  activatedAt: "2026-01-01T00:00:00Z",
  initialProfileCode: "free",
});
function inputs() {
  const org: IAM.OrganizationState = {
    organizationId: target.org,
    handle: "one",
    ownerUserId: "owner",
    lifecycle: "ACTIVE",
    lifecycleGeneration: 0,
    effectiveState: "ACTIVE",
    effectiveSuspended: false,
    holds: [],
    deletionRequest: null,
  };
  const account: Account = {
    ...target,
    creationKey: "stable",
    customerId: "customer",
    ownerId: "owner",
    history: {},
    summary: null,
  };
  const profile: NonNullable<Operations.GetEntitlementStateResult["profile"]> = {
    id: "v1",
    code: "free",
    version: 1,
    active: true,
    activationError: null,
    overrides: [],
    scheduled: [],
  };
  const customer: Customer = {
    id: "customer",
    ownerId: "owner",
    email: "owner@example.test",
    state: "active",
    subscriptions: [{ id: "subscription", active: true, price: "monthly", monthlyMinor: 2900 }],
    charges: [{ ...paid }],
  };
  return {
    org,
    account,
    policy: { profile, services: [] },
    customer,
    now,
    email: customer.email!,
    prices: { monthly: { profileCode: "pro" } },
  } satisfies Inputs;
}

test("SC-b4dl restore before deletion defers renewal, then corrects midnight once", () => {
  const input = inputs();
  input.org.lifecycleGeneration = 2;
  input.policy.profile.code = "pro";
  const history = (input.account.history = observe({}, [restore, restore], input.org, input.email));
  const unresolved = decide(input);
  assert.equal(unresolved.action, undefined);
  assert.deepEqual(unresolved.summary.review, ["RENEWAL:charge"]);
  assert.equal(unresolved.summary.paidThrough, null);
  const complete = (input.account.history = observe(
    history,
    [removal, removal, restore],
    input.org,
    input.email,
  ));
  assert.equal(complete.requests?.a?.finalContact, input.email);
  assert.equal(
    classify({ ...paid, chargedAt: "2026-03-19T23:50:00.000499Z" }, complete, input.org),
    "valid",
  );
  assert.equal(classify({ ...paid, chargedAt: cutoff }, complete, input.org), "reverse");
  assert.equal(
    classify({ ...paid, chargedAt: "2026-03-20T00:10:00.000000Z" }, complete, input.org),
    "reverse",
  );
  assert.equal(classify({ ...paid, chargedAt: restored }, complete, input.org), "valid");
  assert.deepEqual(decide(input).action, { kind: "adjust", chargeId: "charge" });
  input.customer.charges[0]!.status = "refunded";
  const { action, summary } = decide(input);
  assert.ok(action?.kind === "operations.applyEntitlements");
  assert.equal(action.body.profileCode, "free");
  assert.equal(summary.paidThrough, null);
  input.policy.profile.code = "free";
  input.account.history = observe(complete, [restore, removal], input.org);
  assert.equal(decide(input).action, undefined);
  input.customer.charges.push({ ...paid, id: "new", chargedAt: restored });
  assert.equal(decide(input).summary.paidThrough, paid.through);
});

test("SC-b4dl a later purge does not prove that an earlier deletion was never restored", () => {
  const input = inputs();
  input.org.lifecycle = "PURGED";
  input.org.lifecycleGeneration = 4;
  const purged = platform("organization.purged", {
    requestId: "b", lifecycleGeneration: 4, purgedAt: "2026-06-01T00:00:00Z",
  });
  const history = observe({}, [removal, purged], input.org);
  assert.equal(classify({ ...paid, chargedAt: restored }, history, input.org), "review");
});

test("SC-b4ho a missing contact does not preserve a settled hold", () => {
  const input = inputs();
  input.org.holds = [{ source: "BILLING", active: true, generation: 1, changedAt: restored, reason: "due" }];
  assert.equal(decide({ ...input, email: undefined }).action?.kind, "iam.clearHold");
});

test("SC-b4cn scan and activation converge using current ownership and a stable creation key", () => {
  const input = inputs();
  input.policy.profile.code = "pro";
  input.org.ownerUserId = "new";
  input.email = "new@example.test";
  input.account.history = observe(
    {},
    [activation, { ...target, source: "scan", id: "page", observed: input.org }, activation],
    input.org,
  );
  const first = decide({ ...input, customer: undefined }).action;
  assert.deepEqual(first, {
    kind: "customer",
    creationKey: "stable",
    owner: "new",
    email: input.email,
  });
  assert.deepEqual(decide(input).action, first);
  input.customer.ownerId = "new";
  input.customer.email = input.email;
  input.customer.charges = [];
  input.customer.subscriptions = [];
  const existing = decide(input);
  assert.equal(existing.action, undefined);
  assert.equal(existing.summary.profile, "pro");
  assert.equal(existing.summary.paidThrough, null);
  input.org.lifecycle = "PURGED";
  input.org.ownerUserId = null;
  input.account.history = observe(input.account.history, [activation], input.org);
  assert.equal(decide({ ...input, customer: undefined }).action, undefined);
  assert.deepEqual(decide(input).action, { kind: "status", status: "archived" });
  input.customer.state = "archived";
  assert.equal(decide(input).action, undefined);
});

test("SC-b4ho a delayed release, lost reply and second subscription cannot undo the latest debt", async () => {
  const input = inputs();
  input.policy.profile.code = "pro";
  const layer = (source: "OPERATOR" | "BILLING", active: boolean, generation: number) => ({
    source,
    active,
    generation,
    changedAt: restored,
    reason: "test",
  });
  const operator = layer("OPERATOR", true, 1);
  input.org.holds = [operator, layer("BILLING", true, 1)];
  const commands: Command[] = [];
  const receipts = new Map<string, Receipt>();
  let pending: Command | null = null;
  let snapshots = 0;
  let waits = 0;
  const steps: Steps = {
    pending: async () => pending,
    load: async () => ({ account: input.account, notices: [] }),
    snapshot: async () => {
      assert.equal(pending, null);
      snapshots++;
      return input;
    },
    key: (i) => "k" + i,
    resolve: async (action, commandKey) => {
      assert.equal(pending, null);
      pending = { ...target, commandKey, action };
      commands.push(pending);
      return pending;
    },
    send: async ({ action, commandKey }) => {
      const receipt = receipts.get(commandKey);
      if (receipt) return receipt;
      const active = action.kind === "iam.setHold";
      assert.equal(action.kind, active ? "iam.setHold" : "iam.clearHold");
      assert.ok(!("source" in action.body));
      input.org.holds = [operator, layer("BILLING", active, active ? 3 : 2)];
      const response = { ok: true, result: { changed: true } } as const;
      receipts.set(commandKey, response);
      if (!active) {
        input.customer.subscriptions.push({
          id: "second",
          price: "monthly",
          active: true,
          monthlyMinor: 2900,
        });
        input.customer.charges.push({
          ...paid,
          subscriptionId: "second",
          id: "debt",
          status: "due",
        });
        return null;
      }
      return response;
    },
    settle: async (command) => {
      assert.deepEqual(command, pending);
      pending = null;
    },
    wait: async () => {
      waits++;
      assert.equal(snapshots, 1);
    },
    complete: async (_a, _h, _n, _c, _o, summary) => {
      assert.equal(summary.balanceMinor, 2900);
    },
  };
  await reconcile(target, steps);
  assert.equal(waits, 1);
  assert.deepEqual(
    commands.map((c) => c.action.kind),
    ["iam.clearHold", "iam.setHold"],
  );
  await steps.send(commands[0]!);
  assert.deepEqual(input.org.holds, [operator, layer("BILLING", true, 3)]);
  const changed = (active: boolean, generation: number) =>
    platform(
      "organization.holdChanged",
      {
        ...layer("BILLING", active, generation),
        effectiveSuspended: true,
      },
      "hold-" + generation,
    );
  const history = observe({}, [changed(true, 3), changed(false, 2)], input.org);
  assert.deepEqual(history.holds, {
    BILLING: { active: true, generation: 3 },
    OPERATOR: { active: true, generation: 1 },
  });
});

test("SC-b4pf a later subscription price does not change paid coverage", () => {
  const input = inputs();
  input.customer.subscriptions[0]!.price = "future";
  const { action } = decide(input);
  assert.ok(action?.kind === "operations.applyEntitlements");
  assert.equal(action.body.profileCode, "pro");
});

test("SC-b4pf yields the partition with the original command still pending", async () => {
  const old = { ...target, commandKey: "old", action: decide(inputs()).action! };
  const unexpected = async () => assert.fail("Cannot proceed past an unresolved command");
  let attempts = 0;
  await reconcile(target, {
    pending: async () => old,
    send: async (command) => {
      assert.deepEqual(command, old);
      attempts++;
      return null;
    },
    wait: async () => {},
    snapshot: unexpected,
    load: unexpected,
    key: () => assert.fail("Unexpected new command"),
    resolve: unexpected,
    settle: unexpected,
    complete: unexpected,
  });
  assert.equal(attempts, 6);
});

test("SC-b4pf restart settles a prior profile command before observing a later cancellation", async () => {
  const input = inputs();
  const action = decide(input).action!;
  assert.equal(action.kind, "operations.applyEntitlements");
  const old = { ...target, commandKey: "old", action };
  const calls: string[] = [];
  const sent = new Set(["old"]);
  input.policy.profile.code = "pro";
  input.customer.charges[0]!.status = "refunded";
  const confirmation = (commandKey: string) =>
    platform(
      "operations.entitlementsApplied",
      {
        commandKey,
        profileCode: commandKey === "old" ? "pro" : "free",
        profileVersion: "1",
        externalRef: "customer",
        effectiveAt: restored,
      },
      commandKey,
    );
  const steps: Steps = {
    pending: async () => old,
    load: async () => ({
      account: input.account,
      notices: [confirmation("new"), confirmation("old")],
    }),
    snapshot: async () => {
      calls.push("read");
      return input;
    },
    key: () => "new",
    resolve: async (action, commandKey) => ({ ...target, action, commandKey }),
    send: async (command) => {
      calls.push(command.commandKey);
      if (!sent.has(command.commandKey)) {
        sent.add(command.commandKey);
        assert.ok(command.action.kind === "operations.applyEntitlements");
        input.policy.profile.code = command.action.body.profileCode!;
      }
      return { ok: true, result: {} };
    },
    settle: async () => {
      calls.push("ack");
    },
    wait: async () => assert.fail("Unexpected timeout"),
    complete: async (_a, history, _n, _c, _o, summary) => {
      assert.equal(summary.latestCommand, "new");
      assert.deepEqual(history.confirmed, ["new", "old"]);
    },
  };
  await reconcile(target, steps);
  assert.deepEqual(calls, ["old", "ack", "read", "new", "ack", "read"]);
  await steps.send(old);
  assert.equal(input.policy.profile.code, "free");
});
