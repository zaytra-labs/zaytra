import type { FrameLocator, Locator, Page, Request } from "@playwright/test";
import { adminOrigin, clientAddress, useAdminBrowser } from "./admin-browser.js";
import { expect, test } from "./api.js";

/**
 * The browser of an owner who also visits Stripe. Only Admin receives the test address: a browser
 * blocks the scripts of Stripe when its requests carry an unknown header.
 */
export function useStripeBrowser() {
  useAdminBrowser();
  test.use({ extraHTTPHeaders: {} });
  test.beforeEach(({ context }) =>
    context.route(adminOrigin + "/**", (route, request) =>
      route.continue({ headers: { ...request.headers(), "x-test-client-ip": clientAddress() } }),
    ),
  );
}

/** Published test cards of Stripe. The secure one always asks for 3-D Secure. */
export const cards = {
  valid: "4242424242424242",
  declined: "4000000000000002",
  secure: "4000002760003184",
};

/** Published test accounts of Stripe. The bank answers some seconds after the payment. */
export const bankAccounts = { valid: "DE89370400440532013000", failing: "DE62370400440532013001" };

/** Billing addresses. The sandbox collects tax only in Poland. */
export const addresses = {
  germany: { country: "Germany", line: "Teststr. 1", postalCode: "10115", city: "Berlin" },
  poland: { country: "Poland", line: "ul. Testowa 1", postalCode: "00-001", city: "Warszawa" },
};
type Address = (typeof addresses)[keyof typeof addresses];

/** The card fields of an invoice and of the portal. Frames with other fields share the title. */
const cardFrame = (page: Page) =>
  page.frameLocator('iframe[title="Secure payment input frame"][src*="elements-inner-payment"]');

async function enterCard(form: FrameLocator, number: string) {
  const input = form.getByLabel("Card number");
  const method = form.getByRole("button", { name: "Card", exact: true });
  await expect(input.or(method).first()).toBeVisible({ timeout: 30_000 });
  if (!(await input.isVisible())) {
    await method.click();
  }
  await input.fill(number);
  await form.getByLabel(/Expiration/).fill("12 / 34");
  await form.getByLabel("Security code").fill("123");
}

const CONFIRMATION = /^https:\/\/api\.stripe\.com\/v1\/(payment_pages|invoices)\/.+\/confirm/;

/**
 * Fill the form and press its button until the browser sends the payment. The form changes its
 * height while it is filled in, and a click can miss the button, so the keyboard presses it. The
 * button is also disabled while Stripe calculates the tax of a new address, and it is ignored for
 * some moments after the page has loaded.
 */
async function submit(page: Page, fill: () => Promise<void>, pay: Locator) {
  let sent = false;
  const watch = (request: Request) => {
    sent ||= request.method() === "POST" && CONFIRMATION.test(request.url());
  };
  const press = async () => {
    if (!sent && (await pay.isEnabled())) {
      await pay.press("Enter");
    }
    await expect.poll(() => sent, { timeout: 2000 }).toBe(true);
  };
  page.on("request", watch);
  try {
    await expect(async () => {
      if (!sent) {
        await fill();
      }
      await expect(press).toPass({ timeout: 15_000 });
    }).toPass({ timeout: 90_000 });
  } finally {
    page.off("request", watch);
  }
}

const checkoutFrame = (page: Page) =>
  page.frameLocator('iframe[title="Secure embedded form frame"]');

async function enterAddress(form: FrameLocator, address: Address) {
  await form.locator('select[autocomplete="billing country"]').selectOption(address.country);
  // Stripe asks for the rest of the address only in some configurations.
  for (const [label, value] of [
    ["Address line 1", address.line],
    ["Postal code", address.postalCode],
    ["City", address.city],
  ] as const) {
    const input = form.getByLabel(label, { exact: true });
    if (await input.isVisible()) {
      await input.fill(value);
    }
  }
}

async function submitCheckout(
  page: Page,
  enterMethod: (form: FrameLocator) => Promise<void>,
  address = addresses.germany,
) {
  const form = checkoutFrame(page);
  const fill = async () => {
    await enterMethod(form);
    await enterAddress(form, address);
  };
  await submit(page, fill, form.getByTestId("payment-form-submit-button"));
}

/** Pay on the hosted checkout. */
export function payOnStripe(page: Page, card = cards.valid, address = addresses.germany) {
  const enterMethod = async (form: FrameLocator) => {
    await enterCard(form, card);
    await form.getByLabel("Name on card").fill("Test Owner");
  };
  return submitCheckout(page, enterMethod, address);
}

/** Pay on the hosted checkout by SEPA Direct Debit. Stripe offers it only for a price in euro. */
export function payByBank(page: Page, iban: string) {
  return submitCheckout(page, async (form) => {
    await form.getByRole("button", { name: /SEPA/ }).press("Enter", { timeout: 30_000 });
    await form.getByLabel("IBAN").fill(iban);
    await form.getByLabel("Full name").fill("Test Owner");
  });
}

export function declinedOnStripe(page: Page) {
  return checkoutFrame(page).getByText("Your card was declined.").first();
}

/** Pay on the hosted page of an invoice. */
export async function payInvoice(page: Page, card = cards.valid) {
  const form = cardFrame(page);
  await submit(
    page,
    () => enterCard(form, card),
    page.getByTestId("hosted-payment-submit-button").first(),
  );
}

/** Answer the 3-D Secure question of the test bank. */
export async function confirmPayment(page: Page) {
  const challenge = () => page.frame({ name: "stripe-challenge-frame" });
  await expect.poll(() => !!challenge(), { timeout: 60_000 }).toBe(true);
  // The button of the test bank does nothing until its page has loaded completely.
  await expect(async () => {
    await challenge()?.getByRole("button", { name: "Complete" }).click({ timeout: 3000 });
    await expect.poll(() => !!challenge(), { timeout: 5000 }).toBe(false);
  }).toPass({ timeout: 60_000 });
}

/** Enter a promotion code on the hosted checkout. */
export async function applyPromotionCode(page: Page, code: string) {
  const input = page.getByRole("textbox", { name: "Add promotion code" });
  await input.fill(code);
  await input.press("Enter");
  await expect(page.getByText(code).first()).toBeVisible();
}

/** Add a card in the customer portal. Stripe uses it for the next payments. */
export async function addCardInPortal(page: Page, card: string) {
  await page.getByRole("link", { name: "Wallet" }).click();
  await page.getByRole("link", { name: "Add payment method" }).click();
  const form = cardFrame(page);
  await enterCard(form, card);
  await form.locator("#payment-countryInput").selectOption("Germany");
  await page.getByRole("checkbox", { name: "Use as default payment method" }).setChecked(true);
  // Stripe offers to save the card in Link with the email filled in, and then asks for a phone.
  const link = form.getByLabel("Email");
  const saved = page.getByText(card.slice(-4)).first();
  await expect(async () => {
    // Stripe can take long to save the card. The button is gone by then.
    if (!(await saved.isVisible())) {
      if (await link.isVisible()) {
        await link.fill("");
      }
      const add = page.getByRole("button", { name: /^Add payment method/ });
      await add.press("Enter", { timeout: 3000 });
    }
    await expect(saved).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
}

/** Cancel the only subscription in the customer portal. It stays active until the period ends. */
export async function cancelInPortal(page: Page) {
  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("link", { name: /due/ }).click();
  await page.getByRole("link", { name: "Cancel plan" }).click();
  await page.getByRole("button", { name: /^Cancel plan/ }).click();
  await expect(page.getByRole("heading", { name: "Plan canceled" })).toBeVisible({
    timeout: 30_000,
  });
}
