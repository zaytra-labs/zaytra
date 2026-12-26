import type { Page } from "@playwright/test";
import {
  adminOrigin,
  answerRequest,
  confirmAction,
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
  providerName: "Stripe",
  uniqueEmail: false,
  sandbox: true,
  connected: false,
  credits: "120",
  platform: "detached",
  overdue: false,
  graceEndsAt: null as string | null,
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
      priority: 1,
      perSeat: false,
      availableForCheckout: true,
    },
    {
      __typename: "BillingPlan",
      label: "Team",
      kind: "subscription",
      price: "price_team",
      priority: 2,
      perSeat: true,
      availableForCheckout: true,
    },
    {
      __typename: "BillingPlan",
      label: "Credit pack",
      kind: "credits",
      price: "price_credits",
      priority: null,
      perSeat: false,
      availableForCheckout: true,
    },
  ],
  subscriptions: [] as object[],
  purchases: [] as object[],
};

const subscription = (price: string, changes: object = {}) => ({
  __typename: "BillingSubscription",
  id: "sub_1",
  status: "active",
  prices: [price],
  quantity: 1,
  endsAt: "2030-01-15T12:00:00.000Z",
  cancelAtEnd: false,
  scheduled: null as object | null,
  unpaidUpgrade: null as object | null,
  ...changes,
});
const subscribed = (sub: ReturnType<typeof subscription>) => ({
  ...account,
  connected: true,
  email: "billing@example.test",
  subscriptions: [sub],
});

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
  perSeat: false,
  quantity: 1,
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
    await answer(page, "BillingPendingCheckout", () => ({ billingPendingCheckout: null }));
    await answer(page, "BillingDebts", () => ({ billingDebts: [] }));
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
      subscriptions: [subscription("price_pro", { status: "past_due", endsAt: null })],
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
    ui: "UI-blat",
    aspect: "recovery",
    title: "an owner continues an unfinished checkout and pays open invoices",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const invoicePage = adminOrigin + "/workspace?invoice=";
    let current: object = { ...account, connected: true };
    let pending: object | null = {
      __typename: "BillingPendingCheckout",
      price: "price_pro",
      requestId: "request_1",
      session: {
        __typename: "BillingCheckout",
        url: adminOrigin + "/workspace?checkout=1",
        checkoutId: "checkout_1",
        clientToken: null,
        transactionId: null,
        sandbox: true,
      },
    };
    await answer(page, "BillingOverview", () => ({ billingAccount: current }));
    await answer(page, "BillingPendingCheckout", () => ({ billingPendingCheckout: pending }));
    await answer(page, "BillingDebts", () => ({
      billingDebts: [
        {
          __typename: "BillingDebt",
          id: "debt_1",
          amount: "2900",
          currency: "USD",
          createdAt: "2030-01-01T00:00:00.000Z",
          url: invoicePage + "debt_1",
        },
      ],
    }));
    await answer(page, "BillingInvoice", () => ({ billingInvoice: invoicePage + "upgrade_1" }));
    await answer(page, "RefreshBilling", () => ({ billingRefresh: true }));
    let polls = 0;
    let lookups = 0;
    page.on("request", (sent) => {
      const operation = sent.url().endsWith("/graphql") && sent.postDataJSON()?.operationName;
      polls += Number(operation === "BillingOverview");
      lookups += Number(operation === "BillingPendingCheckout");
    });
    await openBilling(page, organization);
    await expect(page.getByText("The checkout for Pro is not finished.")).toBeVisible();
    // The page polls the account often after an action. Only the action itself asks the provider.
    await page.getByRole("button", { name: "Refresh", exact: true }).last().click();
    const seen = polls;
    await expect.poll(() => polls, { timeout: 15_000 }).toBeGreaterThan(seen + 2);
    expect(lookups).toBe(2);
    await page.getByRole("button", { name: "Continue checkout" }).click();
    await page.waitForURL(/checkout=1/);

    pending = null;
    for (const [state, text, invoice] of [
      [
        {
          ...subscribed(subscription("price_pro", { status: "past_due" })),
          overdue: true,
          graceEndsAt: "2099-01-15T12:00:00.000Z",
        },
        "$29.00 due since",
        "debt_1",
      ],
      [
        subscribed(
          subscription("price_pro", {
            unpaidUpgrade: {
              __typename: "BillingUnpaidUpgrade",
              price: "price_team",
              invoice: "upgrade_1",
            },
          }),
        ),
        "Team starts once its invoice is paid. The current plan stays until then.",
        "upgrade_1",
      ],
    ] as const) {
      current = state;
      await openBilling(page, organization);
      const notice = page.getByRole("alert").filter({ hasText: text });
      await expect(notice).toBeVisible();
      await expect(page.getByRole("button", { name: "Cancel subscription" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Change plan" })).toHaveCount(0);
      const popup = page.waitForEvent("popup");
      await notice.getByRole("button", { name: "Pay invoice" }).click();
      const tab = await popup;
      await tab.waitForURL(new RegExp("invoice=" + invoice));
      await tab.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-blpc",
    aspect: "error",
    title: "a subscriber upgrades or downgrades, and learns why a change is refused",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    let current = subscribed(subscription("price_pro"));
    let change: object = { data: {} };
    const requests: { price: string; requestId: string }[] = [];
    await answer(page, "BillingOverview", () => ({ billingAccount: current }));
    await answer(page, "BillingPendingCheckout", () => ({ billingPendingCheckout: null }));
    await answer(page, "BillingPricing", () => ({
      billingPricing: [
        offer("price_pro", quote("2900", "month")),
        { ...offer("price_team", quote("4900", "month")), perSeat: true, quantity: 3 },
      ],
    }));
    await page.route("**/graphql", async (route) => {
      const { operationName, variables } = route.request().postDataJSON() ?? {};
      if (operationName !== "ChangeBillingPlan") {
        await route.fallback();
        return;
      }
      requests.push(variables);
      await answerRequest(route, { json: change });
    });
    const changed = (status: string) => ({
      data: {
        billingPlanChange: {
          __typename: "BillingPlanChange",
          status,
          effectiveAt: null,
          url: null,
        },
      },
    });
    const pro = page.getByRole("article", { name: "Pro" });
    const team = page.getByRole("article", { name: "Team" });
    const dialog = page.getByRole("alertdialog");

    await openBilling(page, organization);
    await page.getByRole("button", { name: "Change plan" }).click();
    await expect(pro.getByRole("button", { name: "Current plan" })).toBeDisabled();
    await expect(team).toContainText("per seat/month · 3 now");
    await team.getByRole("button", { name: "Upgrade" }).click();
    const accept = dialog.getByRole("button", { name: "Upgrade and pay" });
    for (const [answered, text] of [
      [
        { data: null, errors: [{ message: "PAYMENT_METHOD_UNSUPPORTED" }] },
        "An upgrade needs a card or another method that confirms at once.",
      ],
      [changed("FAILED"), "The payment was declined."],
    ] as const) {
      change = answered;
      await accept.click();
      await expect(dialog.getByText(text)).toBeVisible();
    }
    change = changed("APPLIED");
    current = subscribed(subscription("price_team", { quantity: 3 }));
    await accept.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("The plan is now Team")).toBeVisible();
    // One dialog repeats one request, so an answer that got lost cannot charge twice.
    expect(new Set(requests.map(({ requestId }) => requestId)).size).toBe(1);
    expect(requests.every(({ price }) => price === "price_team")).toBe(true);

    change = changed("SCHEDULED");
    await pro.getByRole("button", { name: "Downgrade" }).click();
    current = subscribed(
      subscription("price_team", {
        scheduled: {
          __typename: "BillingScheduledChange",
          price: "price_pro",
          at: "2030-01-15T12:00:00.000Z",
          canKeep: true,
        },
      }),
    );
    await dialog.getByRole("button", { name: "Switch plan" }).click();
    await expect(pro.getByRole("button", { name: "Scheduled" })).toBeDisabled();
  },
);

zaytraTest(
  {
    ui: "UI-blch",
    aspect: "happy-path",
    title: "a subscriber cancels, keeps the plan and opens an invoice",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const scheduled = {
      __typename: "BillingScheduledChange",
      price: null,
      at: "2030-01-15T12:00:00.000Z",
      canKeep: true,
    };
    let current: object = {
      ...subscribed(subscription("price_team", { quantity: 3 })),
      purchases: [
        {
          __typename: "BillingPurchase",
          id: "pay_1",
          amount: "14700",
          currency: "USD",
          refunded: "0",
          paidAt: "2029-12-15T12:00:00.000Z",
        },
      ],
    };
    await answer(page, "BillingOverview", () => ({ billingAccount: current }));
    await answer(page, "BillingPendingCheckout", () => ({ billingPendingCheckout: null }));
    await answer(page, "ChangeBillingPlan", () => {
      current = subscribed(subscription("price_team", { cancelAtEnd: true, scheduled }));
      return {
        billingPlanChange: {
          __typename: "BillingPlanChange",
          status: "SCHEDULED",
          effectiveAt: scheduled.at,
          url: null,
        },
      };
    });
    await answer(page, "KeepBillingPlan", () => {
      current = subscribed(subscription("price_team"));
      return { billingPlanKeep: true };
    });
    await answer(page, "BillingInvoice", () => ({
      billingInvoice: adminOrigin + "/workspace?invoice=pay_1",
    }));
    await openBilling(page, organization);
    await expect(page.getByText("3 paid seats")).toBeVisible();
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Open invoice pay_1" }).click();
    const tab = await popup;
    await tab.waitForURL(/invoice=pay_1/);
    await tab.close();

    await page.getByRole("button", { name: "Cancel subscription" }).click();
    await confirmAction(page, "Cancel subscription");
    await expect(page.getByText(/^Team has been canceled but remains active until/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel subscription" })).toHaveCount(0);
    await page.getByRole("button", { name: "Keep current plan" }).click();
    await confirmAction(page, "Keep Team");
    await expect(page.getByRole("button", { name: "Cancel subscription" })).toBeVisible();

    // The provider no longer sells the current price, so the change is final.
    current = subscribed(
      subscription("price_team", {
        scheduled: { ...scheduled, price: "price_pro", canKeep: false },
      }),
    );
    await openBilling(page, organization);
    await expect(page.getByText(/^Team changes to Pro on/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep current plan" })).toHaveCount(0);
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
