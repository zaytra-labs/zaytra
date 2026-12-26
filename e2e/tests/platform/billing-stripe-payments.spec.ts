import { test } from "../../fixtures/api.js";
import { query } from "../../fixtures/database.js";
import {
  billingOwner,
  catalog,
  deliver,
  holdWebhooks,
  limits,
  refund,
  sleepUntil,
  stripe,
  useStripe,
} from "../../fixtures/stripe.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

useStripe();
test.describe.configure({ mode: "parallel", timeout: 300_000 });

const basic = catalog.basic?.price;
const business = catalog.business?.price;
const annual = catalog.annual?.price;
const euro = catalog.euro?.price;
const credits = catalog.credits?.price;
const MINUTE = 60_000;
const WAIT = { timeout: 60_000 };

zaytraTest(
  {
    sc: "SC-w9r2",
    surface: "Query.billingAccount",
    aspects: ["happy-path", "recovery"],
    title: "a full refund takes the credits back, and a partial one asks for a review",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const customer = await owner.connect();
    const invoice = await customer.buy(credits);
    const state = async () => {
      const { credits: balance, needsReview, purchases } = await owner.account();
      return { balance, needsReview, refunded: purchases.map((purchase) => purchase.refunded) };
    };
    await expect.poll(state, WAIT).toEqual({ balance: "10", needsReview: false, refunded: ["0"] });

    await refund(invoice, 200);
    await expect.poll(state, WAIT).toEqual({ balance: "10", needsReview: true, refunded: ["200"] });
    await refund(invoice);
    await expect.poll(state, WAIT).toEqual({ balance: "0", needsReview: false, refunded: ["500"] });
  },
);

zaytraTest(
  {
    sc: ["SC-w9r2", "SC-z3k8"],
    surface: "Mutation.billingRefresh",
    aspect: "recovery",
    title: "lost webhooks are repaired by a refresh and by the daily check",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    const invoice = await sub.buy(credits);
    await owner.expectPlan(basic, limits.basic);
    await expect.poll(async () => (await owner.account()).credits, WAIT).toBe("10");

    const webhooks = await holdWebhooks(request, sub.customer);
    await refund(invoice);
    await stripe.subscriptions.cancel(sub.id);
    const lost = await webhooks.received("charge.refunded", "customer.subscription.deleted");
    expect(await owner.projectLimit()).toBe(limits.basic);

    // A refresh reads the subscription. An old refund waits for the complete daily check.
    await owner.synchronize();
    await owner.expectPlan(null, limits.free);
    expect((await owner.account()).credits).toBe("10");
    await query(
      endpoints.databases.business,
      "UPDATE billing.accounts SET audited_at=now()-interval '25 hours' WHERE org=$1",
      [owner.org],
    );
    await owner.synchronize();
    await expect.poll(async () => (await owner.account()).credits, WAIT).toBe("0");

    // The deliveries that arrive after all change nothing.
    for (const delivery of lost) {
      expect(await deliver(request, delivery)).toBe(204);
    }
    await owner.synchronize();
    await owner.expectPlan(null, limits.free);
    expect((await owner.account()).credits).toBe("0");
  },
);

zaytraTest(
  {
    sc: "SC-w9r2",
    surface: "Query.billingAccount",
    aspects: ["idempotency", "auth-forbidden"],
    title: "repeated and reversed webhooks count once, and a forged one is refused",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);

    const webhooks = await holdWebhooks(request, sub.customer);
    await sub.buy(credits);
    await refund(await sub.buy(credits));
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: (await sub.live()).items.data[0]!.id, price: business }],
      proration_behavior: "none",
    });
    const held = await webhooks.received(
      "invoice.paid",
      "charge.refunded",
      "customer.subscription.updated",
    );
    expect(held.filter(({ type }) => type === "invoice.paid")).toHaveLength(2);

    const forged = {
      ...held[0]!,
      body: held[0]!.body.replace('"livemode": false', '"livemode":0'),
    };
    expect(forged.body).not.toBe(held[0]!.body);
    expect(await deliver(request, forged)).toBe(400);
    expect((await owner.account()).credits).toBe("0");

    for (const delivery of [...held].reverse()) {
      const twice = [deliver(request, delivery), deliver(request, delivery)];
      expect(await Promise.all(twice)).toEqual([204, 204]);
    }
    await owner.expectPlan(business, limits.business);
    // One of the two packs was refunded.
    await expect
      .poll(async () => {
        const { credits: balance, purchases } = await owner.account();
        return { balance, purchases: purchases.length };
      }, WAIT)
      .toEqual({ balance: "10", purchases: 3 });
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    surfaces: ["Mutation.billingPlanChange", "Query.billingAccount"],
    aspect: "recovery",
    title: "an upgrade that nobody pays expires, and the owner can upgrade again",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1, { renewsAt: Date.now() + 60 * MINUTE });
    await owner.expectPlan(basic, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    expect((await owner.changePlan(business)).status).toBe("PENDING");
    const unpaid = async () => (await owner.account()).subscriptions[0]!.unpaidUpgrade;
    await expect.poll(async () => (await unpaid())?.price, WAIT).toBe(business);

    // Stripe keeps the upgrade for less than a day.
    await sub.advance((await sub.live()).pending_update!.expires_at * 1000 + MINUTE);
    await expect.poll(unpaid, WAIT).toBeNull();
    expect((await sub.live()).items.data[0]!.price.id).toBe(basic);
    expect((await sub.invoices()).filter(({ status }) => status === "open")).toEqual([]);
    expect(await owner.account()).toMatchObject({ overdue: false, needsReview: false });
    await owner.expectPlan(basic, limits.basic);

    await sub.payWith("pm_card_visa");
    expect((await owner.changePlan(business)).status).toBe("APPLIED");
    await owner.expectPlan(business, limits.business);
  },
);

zaytraTest(
  {
    sc: "SC-q4m9",
    surface: "Query.billingAccount",
    aspect: "happy-path",
    title: "fewer seats lower the next payment without a refund",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(3);
    const renewsAt = Date.now() + 1.5 * MINUTE;
    const sub = await owner.subscribe(basic, 3, { renewsAt });
    await owner.expectPlan(basic, limits.basic);
    const paid = await sub.invoices();

    await owner.paidSeats(1);
    await owner.synchronize();
    await expect.poll(async () => (await sub.live()).items.data[0]!.quantity, WAIT).toBe(1);
    expect(await sub.invoices()).toHaveLength(paid.length);

    await sleepUntil(renewsAt);
    await sub.renew();
    const [renewal] = await sub.invoices();
    expect(renewal).toMatchObject({ status: "paid", amount_paid: 1000 });
    await expect.poll(async () => (await owner.account()).subscriptions[0]!.quantity, WAIT).toBe(1);
    await owner.expectPlan(basic, limits.basic);
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    surface: "Mutation.billingPlanChange",
    aspect: "validation",
    title: "a plan with another period or currency is refused without a charge",
  },
  async ({ request, endpoints }) => {
    const monthly = await billingOwner(request, endpoints);
    const sub = await monthly.subscribe(basic, 1);
    await monthly.expectPlan(basic, limits.basic);
    await expect(monthly.changePlan(annual)).rejects.toThrow("PLAN_PERIOD_DIFFERS");
    await expect(monthly.changePlan(euro)).rejects.toThrow("PLAN_PERIOD_DIFFERS");
    expect(await sub.invoices()).toHaveLength(1);
    expect((await sub.live()).items.data[0]!.price.id).toBe(basic);

    const european = await billingOwner(request, endpoints);
    const other = await european.subscribe(euro, 1);
    await european.expectPlan(euro, limits.basic);
    await expect(european.changePlan(business)).rejects.toThrow("PLAN_PERIOD_DIFFERS");
    expect(await other.invoices()).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: ["SC-b9t6", "SC-m4v7"],
    surfaces: ["Query.billingAccount", "Query.billingDebts"],
    aspect: "error",
    title: "a first bank debit that fails later ends the plan without a debt",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const customer = await owner.connect();
    // This account of Stripe reports the failure only after the payment has started.
    await customer.payWithBank("DE62370400440532013001");
    const sub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: euro }],
    });
    expect(sub.status).toBe("active");

    await expect
      .poll(async () => (await stripe.subscriptions.retrieve(sub.id)).status, WAIT)
      .toBe("canceled");
    await owner.synchronize();
    await owner.expectPlan(null, limits.free);
    expect(await owner.account()).toMatchObject({ overdue: false, purchases: [] });
    expect(await owner.debts()).toEqual([]);
    expect((await owner.checkout(basic)).url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  },
);

zaytraTest(
  {
    sc: "SC-c5w3",
    surface: "Mutation.billingCheckout",
    aspect: "validation",
    title: "a checkout returns only to a configured address",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await expect(
      owner.checkout(basic, { returnTo: "https://attacker.example.test/settings/billing" }),
    ).rejects.toThrow("RETURN_ADDRESS_NOT_ALLOWED");
    expect(await owner.pendingCheckout()).toBeNull();
  },
);
