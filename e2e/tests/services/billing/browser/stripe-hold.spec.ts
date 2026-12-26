import { adminOrigin, openAdmin } from "../../../../fixtures/admin-browser.js";
import { test } from "../../../../fixtures/api.js";
import {
  billingOwner,
  catalog,
  limits,
  sleepUntil,
  useStripe,
} from "../../../../fixtures/stripe.js";
import { payInvoice, useStripeBrowser } from "../../../../fixtures/stripe-page.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useStripeBrowser();
useStripe("hold");
test.setTimeout(300_000);

zaytraTest(
  {
    sc: ["SC-k7y2", "SC-r2k6"],
    ui: "UI-blop",
    surface: "Query.billingAccount",
    aspects: ["recovery", "auth-forbidden"],
    title: "an unpaid renewal suspends the organization until its owner pays",
  },
  async ({ page, request, endpoints }) => {
    const owner = await billingOwner(request, endpoints);
    const renewsAt = Date.now() + 45_000;
    const sub = await owner.subscribe(catalog.basic.price, 1, { renewsAt });
    await owner.expectPlan(catalog.basic.price, limits.basic);
    await sub.payWith("pm_card_chargeCustomerFail");
    await sleepUntil(renewsAt);
    await sub.renew();
    const access = () =>
      owner.account().then(
        () => "open",
        () => "refused",
      );
    await expect.poll(access, { timeout: 90_000 }).toBe("refused");

    await openAdmin(page, owner.credentials, "/workspace");
    const debt = page.getByRole("alert").filter({ hasText: owner.project.name });
    await debt.getByRole("button", { name: "View amount due" }).click();
    await expect(debt).toContainText("Amount due $10.00");
    await debt.getByRole("button", { name: "Pay outstanding balance" }).click();
    await page.waitForURL(/^https:\/\/invoice\.stripe\.com\//);
    await payInvoice(page);

    await expect.poll(access, { timeout: 90_000 }).toBe("open");
    await owner.expectPlan(catalog.basic.price, limits.basic);
    expect(await owner.account()).toMatchObject({ overdue: false, needsReview: false });
    const invoices = await sub.invoices();
    expect(invoices.filter(({ status }) => status !== "paid")).toEqual([]);
    await page.goto(adminOrigin + "/workspace");
    await expect(page.getByText(owner.project.name).first()).toBeVisible();
    await expect(debt).toHaveCount(0);
  },
);
