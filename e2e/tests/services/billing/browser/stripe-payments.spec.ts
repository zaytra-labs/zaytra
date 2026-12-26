import type { Locator, Page } from "@playwright/test";
import { adminOrigin, openAdmin } from "../../../../fixtures/admin-browser.js";
import { test } from "../../../../fixtures/api.js";
import {
  billingOwner,
  catalog,
  limits,
  productPage,
  promotionCode,
  sleepUntil,
  stripe,
  useStripe,
} from "../../../../fixtures/stripe.js";
import {
  addCardInPortal,
  addresses,
  applyPromotionCode,
  bankAccounts,
  cancelInPortal,
  cards,
  confirmPayment,
  declinedOnStripe,
  payByBank,
  payInvoice,
  payOnStripe,
  useStripeBrowser,
} from "../../../../fixtures/stripe-page.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useStripeBrowser();
useStripe();
test.describe.configure({ mode: "parallel", timeout: 300_000 });

const basic = catalog.basic?.price;
const business = catalog.business?.price;
const euro = catalog.euro?.price;
const DAY = 24 * 60 * 60 * 1000;
/** The price with the standard tax of Poland. */
const TAX = 1.23;

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });
const plan = (page: Page) => page.locator("[data-status]");

type Owner = Awaited<ReturnType<typeof billingOwner>>;

async function openBilling(page: Page, owner: Owner) {
  await openAdmin(page, owner.credentials, "/workspace/" + owner.project.name);
  await page.getByRole("tab", { name: "Plan & Billing" }).click();
  await expect(page.getByText("Account Information")).toBeVisible();
}

/** Press a button of Admin that opens a page of Stripe in a new tab. */
async function openStripe(page: Page, control: Locator, address: RegExp) {
  const popup = page.waitForEvent("popup");
  await control.click();
  const tab = await popup;
  await tab.waitForURL(address);
  return tab;
}

/** Choose a plan in Admin, which opens the hosted checkout. */
async function choosePlan(page: Page, owner: Owner, name: string) {
  await openBilling(page, owner);
  await button(page, "View pricing").click();
  await button(page.getByRole("article", { name, exact: true }), "Buy plan").click();
  await page.waitForURL("https://checkout.stripe.com/**");
}

/** Choose the plan in euro in Admin and pay for it by bank debit. */
async function payEuroByBank(page: Page, owner: Owner, iban: string) {
  // Stripe takes the country of a test customer from the email address.
  await owner.connect({ email: "owner+location_DE@example.test" });
  await choosePlan(page, owner, "Basic in euro");
  await payByBank(page, iban);
}

const paidInvoice = (page: Page) => page.getByText("Invoice paid").first();

zaytraTest(
  {
    sc: ["SC-w9r2", "SC-d3p8"],
    ui: ["UI-blac", "UI-blpc"],
    surfaces: ["Mutation.billingCheckout", "Query.billingCheckoutResult"],
    aspect: "happy-path",
    title: "an owner buys credits after a declined card and a bank confirmation",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await openBilling(page, owner);
    await expect(page.getByTestId("credit-balance")).toHaveText("0 credits");
    await button(page, "Buy More Credits").click();
    await button(
      page.getByRole("article", { name: "10 credits", exact: true }),
      "Buy plan",
    ).click();
    await page.waitForURL("https://checkout.stripe.com/**");

    await payOnStripe(page, cards.declined);
    await expect(declinedOnStripe(page)).toBeVisible({ timeout: 30_000 });
    expect((await owner.account()).credits).toBe("0");
    await payOnStripe(page, cards.secure);
    await confirmPayment(page);
    await page.waitForURL(adminOrigin + "/**", { timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible();
    await button(page, "Return to account").click();
    await expect(page.getByTestId("credit-balance")).toHaveText("10 credits", { timeout: 60_000 });
    // Credits do not change the plan.
    await owner.expectPlan(null, limits.free);
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    ui: "UI-blat",
    surfaces: ["Mutation.billingPlanChange", "Query.billingInvoice"],
    aspect: "recovery",
    title: "an owner pays for a declined upgrade with a bank confirmation",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    expect((await owner.changePlan(business)).status).toBe("PENDING");
    await openBilling(page, owner);
    const notice = page.getByRole("alert").filter({ hasText: "Business starts once" });
    const pay = button(notice, "Pay invoice");
    await expect(pay).toBeVisible({ timeout: 60_000 });
    const invoice = await openStripe(page, pay, /^https:\/\/invoice\.stripe\.com\//);
    await payInvoice(invoice, cards.secure);
    await confirmPayment(invoice);
    await expect(paidInvoice(invoice)).toBeVisible({ timeout: 60_000 });
    await invoice.close();

    await owner.expectPlan(business, limits.business);
    await page.bringToFront();
    await expect(plan(page)).toContainText("Business", { timeout: 60_000 });
    await expect(notice).toHaveCount(0);
  },
);

zaytraTest(
  {
    sc: ["SC-r2k6", "SC-g5n8"],
    ui: "UI-blat",
    surface: "Query.billingDebts",
    aspect: "recovery",
    title: "an owner pays an overdue renewal on the page of Stripe",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const renewsAt = Date.now() + 45_000;
    const sub = await owner.subscribe(basic, 1, { renewsAt });
    await owner.expectPlan(basic, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    await sleepUntil(renewsAt);
    await sub.renew();
    await expect.poll(async () => (await owner.account()).overdue, { timeout: 60_000 }).toBe(true);
    const before = await sub.invoices();

    await openBilling(page, owner);
    const debt = page.getByRole("alert").filter({ hasText: "$10.00 due since" });
    const pay = button(debt, "Pay invoice");
    const invoice = await openStripe(page, pay, /^https:\/\/invoice\.stripe\.com\//);
    await payInvoice(invoice);
    await expect(paidInvoice(invoice)).toBeVisible({ timeout: 60_000 });
    await invoice.close();

    await expect.poll(async () => (await owner.account()).overdue, { timeout: 60_000 }).toBe(false);
    expect(await sub.invoices()).toHaveLength(before.length);
    await page.bringToFront();
    await expect(debt).toHaveCount(0, { timeout: 60_000 });
    await owner.expectPlan(basic, limits.basic);
  },
);

zaytraTest(
  {
    sc: "SC-d3p8",
    surface: "Mutation.billingCheckout",
    aspect: "happy-path",
    title: "a plan paid in the currency of the owner renews",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const start = Date.now();
    // Stripe takes the country of a test customer from the email address.
    const customer = await owner.connect({ clock: start, email: "owner+location_DE@example.test" });
    const { checkoutId, url } = await owner.checkout(basic);
    await page.goto(url);
    await payOnStripe(page);
    await page.waitForURL(adminOrigin + "/**", { timeout: 60_000 });
    const session = await stripe.checkout.sessions.retrieve(checkoutId);
    expect(session).toMatchObject({
      payment_status: "paid",
      currency: "usd",
      presentment_details: { presentment_currency: "eur" },
    });
    await owner.expectPlan(basic, limits.basic);

    await customer.advance(start + 32 * DAY);
    await expect
      .poll(
        async () =>
          (await owner.account()).purchases.map(({ amount, currency }) => amount + currency),
        { timeout: 60_000 },
      )
      .toEqual(["1000USD", "1000USD"]);
    expect((await owner.account()).overdue).toBe(false);
    await owner.expectPlan(basic, limits.basic);
  },
);

zaytraTest(
  {
    sc: "SC-d3p8",
    ui: "UI-blrs",
    surfaces: ["Mutation.billingCheckout", "Query.billingCheckoutResult"],
    aspect: "happy-path",
    title: "a bank debit is confirmed after the owner has left the Stripe page",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await payEuroByBank(page, owner, bankAccounts.valid);
    await expect(page.getByRole("heading", { name: "Payment confirmation pending" })).toBeVisible({
      timeout: 60_000,
    });
    await button(page, "Return to account").click();
    await expect
      .poll(
        async () =>
          (await owner.account()).purchases.map(({ amount, currency }) => amount + currency),
        { timeout: 90_000 },
      )
      .toEqual(["1000EUR"]);
    await expect(plan(page)).toContainText("Basic in euro", { timeout: 60_000 });
    await owner.expectPlan(euro, limits.basic);
    expect((await owner.account()).overdue).toBe(false);
  },
);

zaytraTest(
  {
    sc: ["SC-d3p8", "SC-g5n8"],
    ui: ["UI-blrs", "UI-blat"],
    surfaces: ["Query.billingCheckoutResult", "Query.billingDebts"],
    aspect: "error",
    title: "an owner who returns after a refused bank debit sees the failure and the debt",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const overdue = async () => (await owner.account()).overdue;
    // The owner comes back only after the bank has refused the debit.
    await page.route(
      (url) => url.origin === adminOrigin && url.searchParams.get("billing") === "success",
      async (route) => {
        await expect.poll(overdue, { timeout: 90_000 }).toBe(true);
        await route.fallback();
      },
    );
    await payEuroByBank(page, owner, bankAccounts.failing);
    await expect(page.getByRole("heading", { name: "Payment failed" })).toBeVisible({
      timeout: 120_000,
    });
    await button(page, "Return to account").click();
    const debt = page.getByRole("alert").filter({ hasText: "€10.00 due since" });
    await expect(button(debt, "Pay invoice")).toBeVisible({ timeout: 30_000 });
    expect(await owner.account()).toMatchObject({ purchases: [] });
    expect(await owner.debts()).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: ["SC-d3p8", "SC-t7c2"],
    ui: "UI-blac",
    surfaces: ["Mutation.billingCheckout", "Mutation.billingPlanChange"],
    aspect: "happy-path",
    title: "an owner pays tax on a plan and on the upgrade after it",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const customer = await owner.connect();
    await choosePlan(page, owner, "Basic");
    await payOnStripe(page, cards.valid, addresses.poland);
    await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible({
      timeout: 60_000,
    });
    await button(page, "Return to account").click();
    await owner.expectPlan(basic, limits.basic);
    const { data: sessions } = await stripe.checkout.sessions.list({ customer: customer.id });
    expect(sessions).toHaveLength(1);
    const [session] = sessions;
    expect(session).toMatchObject({
      automatic_tax: { enabled: true, status: "complete" },
      amount_subtotal: 1000,
      amount_total: 1230,
      total_details: { amount_tax: 230 },
    });
    // The history shows what the owner has paid, together with the tax.
    await expect(page.getByRole("cell", { name: "$12.30" })).toBeVisible({ timeout: 60_000 });

    await owner.changePlan(business);
    await owner.expectPlan(business, limits.business);
    const invoices = await customer.invoices();
    expect(invoices).toHaveLength(2);
    for (const invoice of invoices) {
      expect(invoice).toMatchObject({
        status: "paid",
        automatic_tax: { enabled: true, status: "complete" },
      });
      // Stripe rounds the tax of each line, so an upgrade can differ by a cent.
      const net = invoice.total_excluding_tax!;
      expect(net).toBeGreaterThan(0);
      expect(Math.abs(invoice.total - net * TAX)).toBeLessThanOrEqual(1);
    }
    await expect
      .poll(async () => (await owner.account()).purchases.map(({ amount }) => amount).sort(), {
        timeout: 60_000,
      })
      .toEqual(invoices.map(({ amount_paid }) => String(amount_paid)).sort());
    expect((await owner.account()).overdue).toBe(false);
  },
);

zaytraTest(
  {
    sc: ["SC-c5w3", "SC-d3p8"],
    surface: "Mutation.billingCheckout",
    aspect: "happy-path",
    title: "a checkout with a promotion code returns to the page of the product",
  },
  async ({ page, request, endpoints }) => {
    await page.route(productPage + "**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Product settings</h1>" }),
    );
    const owner = await billingOwner(request, endpoints);
    const { url } = await owner.checkout(basic, { returnTo: productPage });
    const returned = (status: string) => (address: URL) =>
      address.href.startsWith(productPage) &&
      address.searchParams.get("billing") === status &&
      !!address.searchParams.get("billingRequest");
    await page.goto(url);
    await page.getByRole("link", { name: /^Back to/ }).click();
    await page.waitForURL(returned("canceled"));

    await page.goto(url);
    await applyPromotionCode(page, await promotionCode(50));
    await payOnStripe(page);
    await page.waitForURL(returned("success"), { timeout: 60_000 });
    await owner.expectPlan(basic, limits.basic);
    await expect
      .poll(async () => (await owner.account()).purchases.map(({ amount }) => amount))
      .toEqual(["500"]);
  },
);

zaytraTest(
  {
    sc: ["SC-h8d2", "SC-t7c2"],
    ui: "UI-blac",
    surface: "Mutation.billingPortal",
    aspect: "happy-path",
    title: "a new card and a cancellation in the Stripe portal reach Admin",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);
    const defaultCard = async () => {
      const customer = await stripe.customers.retrieve(sub.customer);
      return "deleted" in customer ? null : customer.invoice_settings?.default_payment_method;
    };
    const before = await defaultCard();
    await openBilling(page, owner);
    const portal = await openStripe(
      page,
      button(page, "Manage Payment Details"),
      /^https:\/\/billing\.stripe\.com\//,
    );
    await addCardInPortal(portal, "5555555555554444");
    await expect.poll(defaultCard, { timeout: 30_000 }).not.toBe(before);
    await cancelInPortal(portal);
    await portal.getByRole("link", { name: /^Return to .*sandbox/ }).click();
    await portal.waitForURL(adminOrigin + "/workspace/" + owner.project.name + "**");
    await portal.close();

    await page.bringToFront();
    await expect(plan(page)).toContainText("has been canceled but remains active until", {
      timeout: 60_000,
    });
    await expect(button(page, "Keep current plan")).toBeVisible();
    await owner.expectPlan(basic, limits.basic);
  },
);
