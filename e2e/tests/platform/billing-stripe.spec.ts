import { randomUUID } from "node:crypto";
import { test } from "../../fixtures/api.js";
import { query } from "../../fixtures/database.js";
import {
  billingOwner,
  catalog,
  limits,
  sleepUntil,
  stripe,
  useStripe,
} from "../../fixtures/stripe.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

useStripe();
test.describe.configure({ mode: "parallel", timeout: 300_000 });

const basic = catalog.basic?.price;
const business = catalog.business?.price;
const retired = catalog.retired?.price;
const MINUTE = 60_000;

const total = (invoices: { amount_paid: number }[]) =>
  invoices.reduce((sum, invoice) => sum + invoice.amount_paid, 0);

zaytraTest(
  {
    sc: ["SC-e6v4", "SC-q4m9", "SC-v5h2"],
    surfaces: ["Mutation.billingCheckout", "Query.billingPendingCheckout"],
    aspects: ["happy-path", "validation"],
    title: "only one checkout for the confirmed seats stays payable",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(3);
    await expect(owner.checkout(basic, { quantity: 2 })).rejects.toThrow("QUANTITY_CHANGED");
    const first = await owner.checkout(basic, { quantity: 3 });
    const { data } = await stripe.checkout.sessions.listLineItems(first.checkoutId);
    expect(data.map((line) => line.quantity)).toEqual([3]);

    const raced = await Promise.all([
      owner.checkout(basic, { quantity: 3 }),
      owner.checkout(business, { quantity: 3 }),
    ]);
    const states = await Promise.all(
      [first, ...raced].map(async ({ checkoutId }) => ({
        checkoutId,
        status: (await stripe.checkout.sessions.retrieve(checkoutId)).status,
      })),
    );
    expect(states[0]!.status).toBe("expired");
    const open = states.filter(({ status }) => status === "open");
    expect(open).toHaveLength(1);
    expect((await owner.pendingCheckout())?.session.checkoutId).toBe(open[0]!.checkoutId);

    // A closed attempt is refused, and a new one opens.
    const requestId = randomUUID();
    const next = await owner.checkout(basic, { quantity: 3, requestId });
    expect((await owner.checkout(basic, { quantity: 3, requestId })).checkoutId).toBe(
      next.checkoutId,
    );
    await stripe.checkout.sessions.expire(next.checkoutId);
    await expect(owner.checkout(basic, { quantity: 3, requestId })).rejects.toThrow(
      "CHECKOUT_CLOSED",
    );
    await owner.checkout(basic, { quantity: 3 });
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    surfaces: ["Mutation.billingPlanChange", "Query.billingAccount", "Query.billingInvoice"],
    aspect: "happy-path",
    title: "an upgrade charges the difference once and raises the limits",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(3);
    const sub = await owner.subscribe(basic, 3);
    await owner.expectPlan(basic, limits.basic);
    await expect(owner.checkout(business, { quantity: 3 })).rejects.toThrow("SUBSCRIPTION_EXISTS");

    const requestId = randomUUID();
    expect((await owner.changePlan(business, requestId)).status).toBe("APPLIED");
    await owner.expectPlan(business, limits.business);
    const invoices = await sub.invoices();
    expect(invoices).toHaveLength(2);
    // Three seats, from 10 to 25 dollars at the very start of the period.
    expect(total(invoices)).toBeGreaterThan(7400);
    expect(total(invoices)).toBeLessThanOrEqual(7500);
    expect((await owner.changePlan(business, requestId)).status).toBe("APPLIED");
    expect(await sub.invoices()).toHaveLength(2);

    await expect.poll(async () => (await owner.account()).purchases.length).toBe(2);
    const [purchase] = (await owner.account()).purchases;
    expect(await owner.invoice(purchase!.id)).toMatch(/^https:\/\/invoice\.stripe\.com\//);
    const stranger = await billingOwner(request, endpoints);
    await expect(stranger.invoice(purchase!.id)).rejects.toThrow();
  },
);

async function expectUnpaidUpgrade(
  owner: Awaited<ReturnType<typeof billingOwner>>,
  method: "pm_card_chargeCustomerFail" | "pm_card_authenticationRequired",
) {
  await owner.paidSeats(2);
  // The renewal is near, so the seats are updated while the upgrade is unpaid.
  const sub = await owner.subscribe(basic, 2, { renewsAt: Date.now() + 60 * MINUTE });
  await owner.expectPlan(basic, limits.basic);
  await sub.payWith(method);
  const result = await owner.changePlan(business);
  expect(result.status).toBe("PENDING");
  expect(result.url).toMatch(/^https:\/\/invoice\.stripe\.com\//);

  const unpaid = async () => (await owner.account()).subscriptions[0]!.unpaidUpgrade;
  await expect.poll(async () => (await unpaid())?.price, { timeout: 60_000 }).toBe(business);
  const link = await owner.invoice((await unpaid())!.invoice);
  expect(link).toMatch(/^https:\/\/invoice\.stripe\.com\//);

  // Another change would replace the upgrade and leave its invoice open.
  await expect(owner.changePlan(null)).rejects.toThrow("UPGRADE_UNPAID");
  await expect(owner.changePlan(retired)).rejects.toThrow("UPGRADE_UNPAID");
  expect(await owner.changePlan(business)).toMatchObject({ status: "PENDING" });
  const open = (await sub.invoices()).filter(({ status }) => status === "open");
  expect(open).toHaveLength(1);

  // A new number of seats must not replace the update that waits for its payment.
  await owner.paidSeats(4);
  await owner.synchronize();
  const waiting = await sub.live();
  expect(waiting.pending_update).not.toBeNull();
  expect(waiting.items.data[0]).toMatchObject({ price: { id: basic }, quantity: 2 });
  expect(await owner.projectLimit()).toBe(limits.basic);

  await sub.payOpenInvoice();
  await owner.expectPlan(business, limits.business);
  await expect.poll(unpaid, { timeout: 60_000 }).toBeNull();
}

zaytraTest(
  {
    sc: ["SC-t7c2", "SC-v5h2"],
    surface: "Mutation.billingPlanChange",
    aspect: "error",
    title: "an upgrade with a declined card waits for the payment",
  },
  async ({ request, endpoints }) => {
    await expectUnpaidUpgrade(await billingOwner(request, endpoints), "pm_card_chargeCustomerFail");
  },
);

zaytraTest(
  {
    sc: ["SC-t7c2", "SC-v5h2"],
    surface: "Mutation.billingPlanChange",
    aspect: "error",
    title: "an upgrade with a card that asks for 3-D Secure waits for the payment",
  },
  async ({ request, endpoints }) => {
    await expectUnpaidUpgrade(
      await billingOwner(request, endpoints),
      "pm_card_authenticationRequired",
    );
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    surface: "Mutation.billingPlanChange",
    aspect: "validation",
    title: "an upgrade with a bank debit is refused without a charge",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);
    await sub.payWithBank("DE89370400440532013000");
    await expect(owner.changePlan(business)).rejects.toThrow("PAYMENT_METHOD_UNSUPPORTED");
    expect(await sub.invoices()).toHaveLength(1);
    expect((await sub.live()).items.data[0]!.price.id).toBe(basic);
  },
);

zaytraTest(
  {
    sc: ["SC-t7c2", "SC-q4m9"],
    surfaces: ["Mutation.billingPlanChange", "Mutation.billingPlanKeep"],
    aspect: "happy-path",
    title: "a downgrade can be removed, and otherwise starts at the renewal with the new seats",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(3);
    const renewsAt = Date.now() + 2.5 * MINUTE;
    const sub = await owner.subscribe(business, 3, { renewsAt });
    await owner.expectPlan(business, limits.business);
    const paid = await sub.invoices();

    expect((await owner.changePlan(basic)).status).toBe("SCHEDULED");
    await expect(owner.changePlan(null)).rejects.toThrow("PLAN_CHANGE_SCHEDULED");
    expect((await owner.account()).subscriptions[0]!.scheduled).toMatchObject({
      price: basic,
      canKeep: true,
    });
    expect(await owner.keepPlan()).toBe(true);
    expect((await sub.live()).items.data[0]!.price.id).toBe(business);
    expect((await owner.account()).subscriptions[0]!.scheduled).toBeNull();

    expect((await owner.changePlan(basic)).status).toBe("SCHEDULED");
    await owner.paidSeats(4);
    await owner.refresh();
    await expect
      .poll(async () => (await sub.live()).items.data[0]!.quantity, { timeout: 60_000 })
      .toBe(4);
    // Nothing is charged before the renewal, and the paid terms stay.
    expect(await sub.invoices()).toHaveLength(paid.length);
    const before = (await owner.account()).subscriptions[0]!;
    expect(before).toMatchObject({ prices: [business], quantity: 3 });
    expect(await owner.projectLimit()).toBe(limits.business);

    await sleepUntil(renewsAt);
    await sub.renew();
    await owner.expectPlan(basic, limits.basic);
    const [renewal] = await sub.invoices();
    expect(renewal).toMatchObject({ status: "paid", amount_paid: 4000 });
  },
);

zaytraTest(
  {
    sc: "SC-n6d3",
    surfaces: ["Mutation.billingPlanChange", "Mutation.billingPlanKeep"],
    aspect: "validation",
    title: "a change from an archived price is final",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(2);
    const sub = await owner.subscribe(retired, 2, { renewsAt: Date.now() + 60 * MINUTE });
    await owner.expectPlan(retired, limits.business);
    await stripe.prices.update(retired, { active: false });
    // The seats of an archived price can still change.
    await owner.paidSeats(3);
    await owner.refresh();
    await expect
      .poll(async () => (await sub.live()).items.data[0]!.quantity, { timeout: 60_000 })
      .toBe(3);
    expect((await owner.changePlan(basic)).status).toBe("SCHEDULED");
    expect((await owner.account()).subscriptions[0]!.scheduled?.canKeep).toBe(false);
    await expect(owner.keepPlan()).rejects.toThrow("PLAN_CHANGE_UNAVAILABLE");
  },
);

zaytraTest(
  {
    sc: ["SC-t7c2", "SC-m4v7"],
    surfaces: ["Mutation.billingPlanChange", "Mutation.billingPlanKeep"],
    aspect: "happy-path",
    title: "a cancellation can be undone, and a new checkout opens after the end",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);
    expect((await owner.changePlan(null)).status).toBe("SCHEDULED");
    await expect
      .poll(async () => (await owner.account()).subscriptions[0]!.scheduled, { timeout: 60_000 })
      .toMatchObject({ price: null, canKeep: true });
    expect(await owner.projectLimit()).toBe(limits.basic);
    expect(await owner.keepPlan()).toBe(true);
    expect((await sub.live()).cancel_at_period_end).toBe(false);

    await stripe.subscriptions.cancel(sub.id);
    await owner.expectPlan(null, limits.free);
    expect((await owner.checkout(basic)).url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  },
);

zaytraTest(
  {
    sc: ["SC-g5n8", "SC-r2k6"],
    surfaces: ["Query.billingDebts", "Query.billingAccount"],
    aspect: "recovery",
    title: "an unpaid renewal keeps the plan for a week, and its payment restores it",
  },
  async ({ request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const renewsAt = Date.now() + 45_000;
    const sub = await owner.subscribe(basic, 1, { renewsAt });
    await owner.expectPlan(basic, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    await sleepUntil(renewsAt);
    await sub.renew();
    await expect.poll(async () => (await owner.account()).overdue, { timeout: 60_000 }).toBe(true);
    const { graceEndsAt } = await owner.account();
    expect(Date.parse(graceEndsAt!) - Date.now()).toBeGreaterThan(6 * 24 * 60 * MINUTE);
    expect(await owner.projectLimit()).toBe(limits.basic);
    const [debt, ...others] = await owner.debts();
    expect(others).toEqual([]);
    expect(debt!.amount).toBe("1000");

    // The grace period follows the clock of the platform, not the one of Stripe.
    await query(
      endpoints.databases.business,
      "UPDATE billing.accounts SET overdue_since=now()-interval '8 days' WHERE org=$1",
      [owner.org],
    );
    await owner.refresh();
    await expect.poll(owner.projectLimit, { timeout: 60_000 }).toBe(limits.free);

    await sub.payOpenInvoice();
    await owner.expectPlan(basic, limits.basic);
    expect((await owner.account()).overdue).toBe(false);
    expect(await owner.debts()).toEqual([]);
  },
);
