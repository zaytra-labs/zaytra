import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import Stripe from "stripe";
import { openStripeRelay } from "./stripe-relay.mjs";

/** Events that the Billing guide asks a merchant to subscribe to. */
const EVENTS = [
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.pending_update_applied",
  "customer.subscription.pending_update_expired",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.voided",
  "invoice.marked_uncollectible",
  "charge.refunded",
];

/** The merchant comes from the shell or the developer's .env. No other variable is taken from it. */
function merchant() {
  const local = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
  const read = (name) => {
    const value = process.env[name] || local[name];
    if (!value) {
      throw new Error(`Set ${name} to a value of a Stripe sandbox`);
    }
    return value;
  };
  const key = read("BILLING_API_KEY");
  if (!/^(sk|rk)_test_/.test(key)) {
    throw new Error("The Stripe tests accept only a test key");
  }
  return { key, account: read("BILLING_ACCOUNT") };
}

/** The scenarios of tax and of bank debits need settings that only the merchant may change. */
async function requireSettings(stripe) {
  const [tax, registrations, methods] = await Promise.all([
    stripe.tax.settings.retrieve(),
    stripe.tax.registrations.list({ status: "active", limit: 100 }),
    stripe.paymentMethodConfigurations.list(),
  ]);
  if (tax.status !== "active") {
    throw new Error("Set the head office of Stripe Tax in the sandbox");
  }
  // Another country would add tax to the scenarios that expect the bare price.
  if (registrations.data.map(({ country }) => country).join() !== "PL") {
    throw new Error("Register the sandbox for tax in Poland, and in no other country");
  }
  const defaults = methods.data.find((row) => row.is_default);
  if (defaults?.sepa_debit?.display_preference.value !== "on") {
    throw new Error("Turn on SEPA Direct Debit in the payment methods of the sandbox");
  }
}

/** Software as a service for business use. Stripe Tax needs the code of each product. */
const TAX_CODE = "txcd_10103001";

/** A page of the product that may start a checkout. Only the browser of a test answers it. */
const PRODUCT_PAGE = "http://localhost:4999/settings/billing";

/** The plans of one run. Products are archived afterwards, because a used price cannot be deleted. */
async function createCatalog(stripe) {
  const offer = async (name, amount, { interval, currency = "usd" } = {}) => {
    const product = await stripe.products.create({
      name: `zaytra-e2e ${name}`,
      tax_code: TAX_CODE,
      metadata: { zaytra: "e2e" },
    });
    const price = await stripe.prices.create({
      product: product.id,
      currency,
      unit_amount: amount,
      tax_behavior: "exclusive",
      ...(interval ? { recurring: { interval } } : {}),
    });
    return { product: product.id, price: price.id };
  };
  const [basic, business, annual, retired, euro, credits] = await Promise.all([
    offer("Basic", 1000, { interval: "month" }),
    offer("Business", 2500, { interval: "month" }),
    offer("Business annual", 25000, { interval: "year" }),
    offer("Business 2024", 2000, { interval: "month" }),
    offer("Basic in euro", 1000, { interval: "month", currency: "eur" }),
    offer("Credits", 500),
  ]);
  return { basic, business, annual, retired, euro, credits };
}

/**
 * A real Stripe sandbox behind one stand: its plans, and the CLI that forwards signed webhooks.
 * The action applies to an overdue organization, `free` after a week and `hold` at once.
 */
export async function openStripeSandbox(action) {
  if (!["free", "hold"].includes(action)) {
    throw new Error("E2E_STRIPE must be free or hold");
  }
  const { key, account } = merchant();
  const stripe = new Stripe(key, { apiVersion: "2025-04-30.basil" });
  await requireSettings(stripe);
  // The key stays out of the process list.
  const cli = { env: { ...process.env, STRIPE_API_KEY: key } };
  const result = spawnSync("stripe", ["listen", "--print-secret"], {
    ...cli,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const secret = result.stdout?.trim();
  if (result.status !== 0 || !secret) {
    throw new Error("Could not obtain the Stripe webhook signing secret");
  }
  const catalog = await createCatalog(stripe);
  let listener;
  let relay;
  return {
    env: {
      BILLING_API_KEY: key,
      BILLING_WEBHOOK_SECRET: secret,
      E2E_STRIPE_CATALOG: JSON.stringify(catalog),
      E2E_PRODUCT_PAGE: PRODUCT_PAGE,
    },
    /** Connect Billing to the sandbox and to the limits of the platform. */
    configure(config) {
      const { admin, services } = config;
      services.iam.billingService = "billing";
      services.operations.integrations = ["billing"];
      services.billing.payments = {
        instance: config.workflows.instance_id,
        account,
        provider: "stripe",
        environment: "sandbox",
        platform: "broker",
        returnUrl: admin.public_base_url,
        returnUrls: [PRODUCT_PAGE],
        quantityAction: "test.paidSeats",
        overdue: { graceDays: action === "free" ? 7 : 0, action },
        freeProfileCode: "free",
        plans: [
          {
            kind: "subscription",
            label: "Basic",
            priority: 2,
            profileCode: "basic",
            perSeat: true,
            price: catalog.basic.price,
          },
          {
            kind: "subscription",
            label: "Business",
            priority: 3,
            profileCode: "business",
            perSeat: true,
            price: catalog.business.price,
          },
          {
            kind: "subscription",
            label: "Business annual",
            priority: 4,
            profileCode: "business",
            perSeat: true,
            price: catalog.annual.price,
          },
          {
            kind: "subscription",
            label: "Basic in euro",
            priority: 1,
            profileCode: "basic",
            perSeat: true,
            price: catalog.euro.price,
          },
          {
            kind: "subscription",
            label: "Business 2024",
            priority: 3,
            profileCode: "business",
            perSeat: true,
            availableForCheckout: false,
            price: catalog.retired.price,
          },
          { kind: "credits", label: "10 credits", credits: 10, price: catalog.credits.price },
        ],
      };
    },
    /** Forward the webhooks, and return the addresses that the tests need. */
    async listen(port) {
      const target = `http://127.0.0.1:${port}/billing/webhooks/stripe`;
      relay = await openStripeRelay(target);
      listener = spawn("stripe", ["listen", "--events", EVENTS.join(), "--forward-to", relay.url], {
        ...cli,
        stdio: ["ignore", "pipe", "pipe"],
      });
      // Either stream can contain the signing secret. Drain both without logging any bytes.
      const marker = "Ready!";
      let timer;
      await new Promise((accept, reject) => {
        timer = setTimeout(() => reject(new Error("stripe listen is not ready")), 30_000);
        for (const stream of [listener.stdout, listener.stderr]) {
          let tail = "";
          stream.on("data", (chunk) => {
            const text = tail + chunk.toString();
            if (text.includes(marker)) accept();
            tail = text.slice(1 - marker.length);
          });
        }
        listener.once("error", () => reject(new Error("Could not start stripe listen")));
        listener.once("exit", (code, signal) =>
          reject(new Error(`stripe listen exited (${code ?? signal})`)),
        );
      }).finally(() => clearTimeout(timer));
      return { E2E_STRIPE_RELAY: relay.url, E2E_STRIPE_WEBHOOK: target };
    },
    async close() {
      listener?.kill("SIGTERM");
      await relay?.close();
      await Promise.all(
        Object.values(catalog).map(async ({ product, price }) => {
          await stripe.prices.update(price, { active: false });
          await stripe.products.update(product, { active: false });
        }),
      );
    },
  };
}
