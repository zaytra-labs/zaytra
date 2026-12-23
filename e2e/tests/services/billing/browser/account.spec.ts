import type { Page } from "@playwright/test";
import {
  adminOrigin,
  answerRequest,
  failOperation,
  openWorkspace,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

// The test stack has no payment provider, so these tests answer as a stack that has one.
const account = {
  __typename: "BillingAccount",
  ownerName: "Test Owner",
  email: null as string | null,
  provider: "stripe",
  sandbox: true,
  connected: false,
  credits: "120",
  platform: "detached",
  overdue: false,
  needsReview: false,
  checkoutMismatch: false,
  awaitingDelivery: false,
  syncedAt: null as string | null,
  plans: [
    {
      __typename: "BillingPlan",
      label: "Pro",
      kind: "subscription",
      price: "price_pro",
      availableForCheckout: true,
    },
    {
      __typename: "BillingPlan",
      label: "Credit pack",
      kind: "credits",
      price: "price_credits",
      availableForCheckout: true,
    },
  ],
  subscriptions: [] as object[],
  purchases: [] as object[],
};

const quote = (amount: string, interval: string | null) => ({
  __typename: "BillingQuote",
  amount,
  currency: "USD",
  interval,
  frequency: interval ? 1 : null,
});
const offer = (price: string, value: ReturnType<typeof quote> | null) => ({
  __typename: "BillingOffer",
  price,
  description: null,
  features: ["Priority support"],
  featured: false,
  quote: value,
});

async function answer(page: Page, operation: string, data: () => object) {
  await page.route("**/graphql", async (route) => {
    if (route.request().postDataJSON()?.operationName === operation) {
      await answerRequest(route, { json: { data: data() } });
    } else {
      await route.fallback();
    }
  });
}

async function openBilling(page: Page, organization: string) {
  await page.goto(adminOrigin + "/workspace/" + organization);
  await page.getByRole("tab", { name: "Plan & Billing" }).click();
}

zaytraTest(
  {
    ui: "UI-blnc",
    surface: "Query.billingAccount",
    aspect: "recovery",
    title: "an owner learns that payments are not configured, also after a failed load",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const restore = await failOperation(page, "BillingOverview");
    await openBilling(page, organization);
    const error = page.getByTestId("billing-load-error");
    await expect(error).toContainText("Could not load billing for this organization.");
    await restore();
    await error.getByRole("button", { name: "Retry" }).click();
    await expect(
      page.getByText("Payments are not configured for this installation."),
    ).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-blac",
    aspect: "happy-path",
    title: "the billing account shows the plan, the credits, the payments and what needs attention",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    let current = account;
    await answer(page, "BillingOverview", () => ({ billingAccount: current }));
    await openBilling(page, organization);
    await expect(page.getByText("Free Plan")).toBeVisible();
    await expect(page.getByText("Sandbox", { exact: true })).toBeVisible();
    await expect(page.getByTestId("credit-balance")).toHaveText("120 credits");
    await expect(page.getByRole("button", { name: "Buy More Credits" })).toBeVisible();
    await expect(page.getByText("Payment history")).toHaveCount(0);
    await expect(
      page.getByText("Local billing only. Platform limits and access are unchanged."),
    ).toBeVisible();

    current = {
      ...account,
      connected: true,
      email: "billing@example.test",
      platform: "attached",
      overdue: true,
      needsReview: true,
      awaitingDelivery: true,
      syncedAt: new Date().toISOString(),
      subscriptions: [
        {
          __typename: "BillingSubscription",
          id: "sub_1",
          status: "past_due",
          prices: ["price_pro"],
          endsAt: null,
          cancelAtEnd: false,
        },
      ],
      purchases: [
        {
          __typename: "BillingPurchase",
          id: "pay_1",
          amount: "2900",
          currency: "USD",
          refunded: "500",
          paidAt: null,
        },
      ],
    };
    await openBilling(page, organization);
    for (const text of [
      "Payment overdue",
      "A payment needs review",
      "Waiting for platform confirmation",
      "Payment for Pro is past due. Please update your payment information.",
    ]) {
      await expect(page.getByText(text)).toBeVisible();
    }
    const payment = page.getByRole("row").filter({ hasText: "pay_1" });
    await expect(payment).toContainText("$29.00");
    await expect(payment).toContainText("$5.00");
    await expect(payment).toContainText("No capture time");

    const refresh = page.getByRole("button", { name: "Refresh", exact: true }).last();
    const restore = await failOperation(page, "RefreshBilling");
    await refresh.click();
    await expect(page.getByText("Billing request failed")).toBeVisible();
    await restore();
    await answer(page, "RefreshBilling", () => ({ billingRefresh: true }));
    await refresh.click();
    await expect(page.getByText("Synchronization requested")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-blpr",
    aspect: "error",
    title: "the plans need a price and a billing email before a purchase",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    let offers = [
      offer("price_pro", quote("2900", "month")),
      offer("price_credits", null as ReturnType<typeof quote> | null),
    ];
    await answer(page, "BillingOverview", () => ({ billingAccount: account }));
    await answer(page, "BillingPricing", () => ({ billingPricing: offers }));
    await openBilling(page, organization);
    await page.getByRole("button", { name: "View pricing" }).click();
    await expect(page.getByRole("heading", { name: "Pick your pricing" })).toBeVisible();
    const pro = page.getByRole("article", { name: "Pro" });
    const buy = pro.getByRole("button", { name: "Buy plan" });
    await expect(pro).toContainText("$29.00");
    await expect(pro).toContainText("/month");
    await expect(page.getByText("Some prices are unavailable.")).toBeVisible();
    await expect(page.getByRole("article", { name: "Credit pack" })).toContainText(
      "Price unavailable",
    );
    await expect(buy).toBeDisabled();
    await page.getByLabel(/^Billing email/).fill("not-an-email");
    await expect(buy).toBeDisabled();
    await page.getByLabel(/^Billing email/).fill("billing@example.test");
    await expect(buy).toBeEnabled();
    await failOperation(page, "StartBillingCheckout");
    await buy.click();
    await expect(page.getByText("Refresh the account before retrying.")).toBeVisible();

    offers = [];
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("No plans are available for purchase.")).toBeVisible();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByText("Account Information")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-blrs",
    aspect: "happy-path",
    title: "the return from a checkout shows the confirmed result and leads to the account",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    let result = "SUCCESS";
    await answer(page, "BillingOverview", () => ({ billingAccount: account }));
    await answer(page, "BillingPricing", () => ({
      billingPricing: [offer("price_pro", quote("2900", "month"))],
    }));
    await answer(page, "BillingCheckoutResult", () => ({ billingCheckoutResult: result }));
    await answer(page, "RefreshBilling", () => ({ billingRefresh: true }));
    // The provider answers with the return address that Billing gives it.
    await answer(page, "StartBillingCheckout", () => ({
      billingCheckout: {
        __typename: "BillingCheckout",
        url: adminOrigin + "/workspace/" + organization + "?checkout=1",
        checkoutId: "checkout_1",
        clientToken: null,
        transactionId: null,
        sandbox: true,
      },
    }));
    for (const [answered, status, text] of [
      ["SUCCESS", "success", "Payment successful"],
      ["PENDING", "success", "Payment confirmation pending"],
      ["SUCCESS", "canceled", "Payment canceled"],
    ]) {
      result = answered;
      await openBilling(page, organization);
      await page.getByRole("button", { name: "View pricing" }).click();
      await page.getByLabel(/^Billing email/).fill("billing@example.test");
      await page.getByRole("button", { name: "Buy plan" }).click();
      await page.waitForURL(/checkout=1/);
      const requestId = await page.evaluate(() =>
        Object.keys(sessionStorage)
          .find((key) => key.startsWith("billing.checkout."))!
          .split(".")
          .at(-1)!,
      );
      await page.goto(
        `${adminOrigin}/workspace/${organization}?billing=${status}&billingRequest=${requestId}`,
      );
      const tab = page.getByRole("tab", { name: "Plan & Billing" });
      await tab.click();
      await expect(page.getByRole("heading", { name: text })).toBeVisible();
      await page.getByRole("button", { name: "Return to account" }).click();
      await expect(page.getByText("Account Information")).toBeVisible();
      await expect(page).not.toHaveURL(/billingRequest/);
    }
  },
);

zaytraTest(
  {
    ui: "UI-blop",
    aspect: "error",
    title: "an owner without access still sees the debt of the organization",
  },
  async ({ page, request, endpoints }) => {
    let failed = false;
    let amount = 2900;
    await page.route("**/graphql", async (route) => {
      if (!route.request().headers()["x-zaytra-owner-recovery"]) {
        await route.fallback();
        return;
      }
      const { operation } = route.request().postDataJSON();
      if (operation === "list") {
        await route.fulfill({ json: { organizations: [{ id: "debt", name: "Closed studio" }] } });
      } else if (failed) {
        await route.fulfill({ status: 503, json: {} });
      } else if (operation === "balance") {
        await route.fulfill({ json: { currency: "USD", amountMinor: amount } });
      } else {
        await route.fulfill({ status: 403, json: {} });
      }
    });
    await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const debt = page.getByRole("alert").filter({ hasText: "Closed studio" });
    failed = true;
    await debt.getByRole("button", { name: "View amount due" }).click();
    await expect(debt.getByText("Payment service unavailable. Please try again.")).toBeVisible();
    failed = false;
    await debt.getByRole("button", { name: "View amount due" }).click();
    await expect(debt.getByText("Amount due $29.00")).toBeVisible();
    await debt.getByRole("button", { name: "Pay outstanding balance" }).click();
    // The payment was refused: the owner no longer has this debt.
    await expect(debt).toHaveCount(0);
    amount = 0;
    await page.reload();
    await debt.getByRole("button", { name: "View amount due" }).click();
    await expect(debt.getByRole("button", { name: "Pay outstanding balance" })).toBeDisabled();
  },
);
