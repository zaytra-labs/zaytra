// Sandbox browser checkout and credit assertions. Use a disposable sandbox owner.
import { test, expect } from "@playwright/test";

const url = process.env.BILLING_E2E_URL;
const provider = process.env.BILLING_E2E_SANDBOX;
const owner = process.env.BILLING_E2E_OWNER_STATE;
test.skip(
  !url || !owner || !["stripe", "paddle"].includes(provider ?? ""),
  "Requires explicit sandbox configuration",
);
test.use({ storageState: owner });
test.describe.configure({ mode: "serial" });
for (const kind of ["credits", "subscription"] as const) {
  test("owner purchases " + kind + " and opens the customer portal", async ({ page }) => {
    test.setTimeout(150000);
    await page.goto(url!);
    await expect(page.getByText("Sandbox", { exact: true })).toBeVisible();
    const balance = page.getByTestId("credit-balance");
    const before = Number((await balance.innerText()).match(/(\d+) credits/)![1]);
    await page
      .getByRole("button", { name: kind === "credits" ? "Buy More Credits" : "View pricing" })
      .click();
    await expect(page.getByRole("heading", { name: "Pick your pricing" })).toBeVisible();
    const offer = page.getByRole("article", { name: kind === "credits" ? "10 credits" : "Pro" });
    await offer.getByRole("button", { name: "Buy plan" }).click();
    if (provider === "stripe") {
      await page.waitForURL("https://checkout.stripe.com/**");
      const form = page.frameLocator('iframe[title="Secure embedded form frame"]');
      const card = form.getByRole("button", { name: "Card", exact: true });
      const number = form.getByLabel("Card number");
      await expect(number.or(card)).toBeVisible({ timeout: 30000 });
      if (await card.isVisible()) {
        await card.click();
      }
      await number.fill("4242424242424242");
      await form
        .getByLabel(/Expiration/)
        .fill("12" + String(new Date().getFullYear() + 2).slice(-2));
      await form.getByLabel("Security code").fill("123");
      await form.getByLabel("Name on card").fill("Test User");
      await form.locator('select[autocomplete="billing country"]').selectOption("Germany");
      await form.getByTestId("payment-form-submit-button").click();
    } else {
      const frame = page.frameLocator('iframe[src*="sandbox"][src*="paddle"]');
      await expect(frame.locator("body")).toBeVisible({ timeout: 30000 });
      const country = frame.locator('select[name="country"]');
      if (await country.isVisible()) {
        await country.selectOption("US");
      }
      const postal = frame.getByLabel(/zip|postal/i).first();
      if (await postal.isVisible()) {
        await postal.fill("10001");
      }
      const next = frame.getByRole("button", { name: /continue|proceed/i }).first();
      if (await next.isVisible()) {
        await next.click();
      }
      const card = frame.getByRole("button", { name: /pay by card|credit card/i }).first();
      if (await card.isVisible()) {
        await card.click();
      }
      await frame.locator('input[autocomplete="cc-number"]').fill("4242424242424242");
      await frame
        .locator('input[autocomplete="cc-exp"]')
        .fill("12" + String(new Date().getFullYear() + 2).slice(-2));
      await frame.locator('input[autocomplete="cc-csc"]').fill("123");
      const name = frame.locator('input[autocomplete="cc-name"]');
      if (await name.isVisible()) {
        await name.fill("Test User");
      }
      await frame.getByRole("button", { name: /pay now|subscribe|buy now/i }).click();
    }
    await expect(
      page.getByRole("heading", {
        name: /Payment Successful|Payment confirmation pending/,
      }),
    ).toBeVisible({ timeout: 90000 });
    await expect(page.getByRole("heading", { name: "Account Information" })).toBeVisible({
      timeout: 15000,
    });
    await expect(balance).toHaveText(before + (kind === "credits" ? 10 : 0) + " credits", {
      timeout: 90000,
    });
    if (kind === "subscription") {
      await expect(
        page.locator('[data-status="active"],[data-status="trialing"]').first(),
      ).toContainText("Pro", { timeout: 90000 });
      await page.getByRole("button", { name: "View pricing" }).click();
      await expect(page.getByRole("button", { name: "Manage Subscription" }).first()).toBeVisible();
      await page.getByRole("button", { name: "← Account", exact: true }).click();
    }
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Manage Payment Details" }).click();
    const portal = await popup;
    await portal.waitForURL(
      provider === "stripe"
        ? /^https:\/\/billing\.stripe\.com\//
        : /^https:\/\/([\w-]+\.)*paddle\.com\//,
    );
    await portal.close();
  });
}
