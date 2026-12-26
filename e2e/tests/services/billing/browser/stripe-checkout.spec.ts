import type { Locator, Page } from "@playwright/test";
import { adminOrigin, confirmAction, openAdmin } from "../../../../fixtures/admin-browser.js";
import { test } from "../../../../fixtures/api.js";
import { billingOwner, catalog, limits, stripe, useStripe } from "../../../../fixtures/stripe.js";
import { payOnStripe, useStripeBrowser } from "../../../../fixtures/stripe-page.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useStripeBrowser();
useStripe();
test.setTimeout(300_000);

const basic = catalog.basic?.price;
const business = catalog.business?.price;

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });
const plan = (page: Page) => page.locator("[data-status]");

async function openBilling(page: Page) {
  await page.getByRole("tab", { name: "Plan & Billing" }).click();
  await expect(page.getByText("Account Information")).toBeVisible();
}

/** Open the plans from the account page and press the button of one of them. */
async function choose(page: Page, from: string, label: string, action: string) {
  await button(page, from).click();
  await button(page.getByRole("article", { name: label, exact: true }), action).click();
}

async function opensStripe(page: Page, control: Locator, address: RegExp) {
  const popup = page.waitForEvent("popup");
  await control.click();
  const tab = await popup;
  await tab.waitForURL(address);
  await tab.close();
}

zaytraTest(
  {
    sc: ["SC-t7c2", "SC-d3p8"],
    ui: ["UI-blat", "UI-blpc", "UI-blch"],
    surfaces: ["Mutation.billingCheckout", "Mutation.billingPlanChange", "Mutation.billingPortal"],
    aspect: "happy-path",
    title: "an owner pays on the Stripe page and then manages the plan in Admin",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    await owner.paidSeats(2);
    await openAdmin(page, owner.credentials, "/workspace/" + owner.project.name);
    await openBilling(page);
    await expect(page.getByText("Free Plan")).toBeVisible();

    await choose(page, "View pricing", "Basic", "Buy plan");
    await page.waitForURL("https://checkout.stripe.com/**");
    await page.getByRole("link", { name: /^Back to/ }).click();
    await expect(page.getByRole("heading", { name: "Payment canceled" })).toBeVisible();
    await button(page, "Return to account").click();
    await expect(page.getByText("The checkout for Basic is not finished.")).toBeVisible();
    await button(page, "Continue checkout").click();
    await page.waitForURL("https://checkout.stripe.com/**");
    await payOnStripe(page);
    await page.waitForURL(adminOrigin + "/**", { timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible();
    await button(page, "Return to account").click();
    await expect(plan(page)).toContainText("Basic", { timeout: 60_000 });
    await expect(plan(page)).toContainText("2 paid seats");
    await expect(page.getByText("The checkout for Basic is not finished.")).toHaveCount(0);
    await owner.expectPlan(basic, limits.basic);

    await choose(page, "Change plan", "Business", "Upgrade");
    await confirmAction(page, "Upgrade and pay");
    await expect(page.getByText("The plan is now Business")).toBeVisible();
    await button(page, "Account").click();
    await expect(plan(page)).toContainText("Business", { timeout: 30_000 });
    await owner.expectPlan(business, limits.business);

    await choose(page, "Change plan", "Basic", "Downgrade");
    await confirmAction(page, "Switch plan");
    await button(page, "Account").click();
    await expect(plan(page)).toContainText("Business changes to Basic on", { timeout: 30_000 });
    await button(page, "Keep current plan").click();
    await confirmAction(page, "Keep Business");
    await expect(plan(page)).not.toContainText("changes to", { timeout: 30_000 });

    await button(page, "Cancel subscription").click();
    await confirmAction(page, "Cancel subscription");
    await expect(plan(page)).toContainText("has been canceled but remains active until", {
      timeout: 30_000,
    });
    await button(page, "Keep current plan").click();
    await confirmAction(page, "Keep Business");
    await expect(button(page, "Cancel subscription")).toBeVisible({ timeout: 30_000 });
    expect(await owner.projectLimit()).toBe(limits.business);

    const invoice = page.getByRole("button", { name: /^Open invoice/ }).first();
    await opensStripe(page, invoice, /^https:\/\/invoice\.stripe\.com\//);
    const portal = button(page, "Manage Payment Details");
    await opensStripe(page, portal, /^https:\/\/billing\.stripe\.com\//);
  },
);

zaytraTest(
  {
    sc: "SC-t7c2",
    ui: "UI-blat",
    surfaces: ["Mutation.billingPlanChange", "Query.billingInvoice"],
    aspect: "recovery",
    title: "an owner finds the invoice of a declined upgrade also after a reload",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const sub = await owner.subscribe(basic, 1);
    await owner.expectPlan(basic, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    await openAdmin(page, owner.credentials, "/workspace/" + owner.project.name);
    await openBilling(page);
    await choose(page, "Change plan", "Business", "Upgrade");
    await confirmAction(page, "Upgrade and pay");

    const notice = page
      .getByRole("alert")
      .filter({ hasText: "Business starts once its invoice is paid." });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await openBilling(page);
    await expect(plan(page)).toContainText("Basic");
    const pay = button(notice, "Pay invoice");
    await opensStripe(page, pay, /^https:\/\/invoice\.stripe\.com\//);

    await sub.payOpenInvoice();
    await expect(plan(page)).toContainText("Business", { timeout: 60_000 });
    await expect(notice).toHaveCount(0);
    expect((await stripe.subscriptions.retrieve(sub.id)).pending_update).toBeNull();
  },
);
