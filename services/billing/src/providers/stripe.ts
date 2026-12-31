import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import Stripe from "stripe";
import type { Config, Debt, Change } from "../domain.js";
import { stripePlan, stripeReader, idOf } from "./stripe-sync.js";
import { stripeSubscriptions } from "./stripe-subscriptions.js";
import type { ProviderDefinition, RedirectProvider } from "./contract.js";
import { signatureHeader } from "./webhook.js";

export function stripeProvider(
  config: Config,
  apiKey: string,
  secret: string,
  sdk?: Stripe,
): RedirectProvider {
  const live = config.environment === "production";
  if (!["sk", "rk"].some((prefix) => apiKey.startsWith(prefix + (live ? "_live_" : "_test_")))) {
    throw Error("Stripe mode mismatch");
  }

  const stripe = sdk ?? new Stripe(apiKey, { apiVersion: "2025-04-30.basil" });
  async function checkoutSession(customer: string, id: string, checkoutKey: string) {
    const session = await stripe.checkout.sessions.retrieve(id);
    if (idOf(session.customer) !== customer || session.client_reference_id !== checkoutKey) {
      throw Error("Unknown checkout");
    }
    return session;
  }
  // A delayed payment method can fail after the customer has left the completed page.
  async function declined(session: Stripe.Checkout.Session) {
    const intents: string[] = [];
    const direct = idOf(session.payment_intent);
    const invoice = idOf(session.invoice);
    if (direct) {
      intents.push(direct);
    } else if (invoice) {
      const rows = await stripe.invoicePayments.list({ invoice, limit: 10 });
      for (const { payment } of rows.data) {
        const intent = idOf(payment.payment_intent);
        if (intent) {
          intents.push(intent);
        }
      }
    }
    const states = await Promise.all(intents.map((id) => stripe.paymentIntents.retrieve(id)));
    return (
      states.length > 0 &&
      states.every((i) => i.status === "requires_payment_method" || i.status === "canceled")
    );
  }

  return {
    ...stripeSubscriptions(stripe),
    checkoutMode: "redirect",
    webhookContentType: "application/json",
    async verify(body, headers) {
      const signature = signatureHeader(headers, "stripe-signature");
      const e = stripe.webhooks.constructEvent(body, signature, secret);
      if (e.livemode !== live || (e.account && e.account !== config.account)) {
        throw Error("Unexpected Stripe account");
      }
      const data = e.data.object;
      const customer = "customer" in data ? idOf(data.customer) : undefined;
      const refresh =
        e.type === "checkout.session.completed" ||
        e.type === "charge.refunded" ||
        e.type.startsWith("invoice.") ||
        e.type.startsWith("customer.subscription.");
      let change: Change | undefined;
      if (e.type === "invoice.deleted" || e.type.startsWith("customer.subscription.")) {
        change = { kind: "state" };
      } else if (e.type === "charge.refunded") {
        const id = idOf(e.data.object.payment_intent);
        if (id) {
          change = { kind: "payment", id };
        }
      } else {
        let id = "id" in data ? data.id : undefined;
        if (e.type === "checkout.session.completed") {
          id = idOf(e.data.object.invoice);
        }
        if (id) {
          change = { kind: "purchase", id };
        }
      }
      return {
        status: 204,
        event:
          refresh && customer
            ? { id: e.id, type: e.type, customer, ...(change ? { change } : {}) }
            : null,
      };
    },
    async customer(binding, email) {
      for await (const candidate of stripe.customers.list({ email, limit: 100 })) {
        if (candidate.metadata.zaytraBinding === binding) {
          return candidate.id;
        }
      }
      const customer = await stripe.customers.create(
        { email, metadata: { userId: binding, zaytraBinding: binding } },
        { idempotencyKey: binding },
      );
      return customer.id;
    },
    async quote(plan) {
      const row = await stripe.prices.retrieve(plan.price);
      if (
        !row.active ||
        row.unit_amount == null ||
        row.billing_scheme !== "per_unit" ||
        row.recurring?.usage_type === "metered" ||
        !!row.recurring !== (plan.kind === "subscription")
      ) {
        return null;
      }
      return {
        amount: String(row.unit_amount),
        currency: row.currency.toUpperCase(),
        interval: row.recurring?.interval ?? null,
        frequency: row.recurring?.interval_count ?? null,
      };
    },
    async checkoutStatus(customer, id, checkoutKey) {
      const session = await checkoutSession(customer, id, checkoutKey);
      if (session.status === "expired") {
        return "CANCELED";
      }
      if (session.status !== "complete") {
        return "PENDING";
      }
      if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
        return "SUCCESS";
      }
      return (await declined(session)) ? "FAILED" : "PENDING";
    },
    async resume(customer, id, checkoutKey) {
      const session = await checkoutSession(customer, id, checkoutKey);
      return session.status === "open" && session.url
        ? { url: session.url, checkoutId: session.id }
        : null;
    },
    async expire(customer, id, checkoutKey) {
      const session = await checkoutSession(customer, id, checkoutKey);
      if (session.status !== "open") {
        return session.status !== "complete";
      }
      try {
        await stripe.checkout.sessions.expire(id);
        return true;
      } catch (error) {
        // The customer may have paid between the two requests.
        const latest = await checkoutSession(customer, id, checkoutKey);
        if (latest.status === "open") {
          throw error;
        }
        return latest.status !== "complete";
      }
    },
    async invoice(customer, id) {
      const invoice = await stripe.invoices.retrieve(id);
      if (idOf(invoice.customer) !== customer) {
        throw Error("Unknown invoice");
      }
      return invoice.hosted_invoice_url ?? null;
    },
    async checkout(customer, plan, key, returnUrl, quantity = 1) {
      if (!returnUrl) {
        throw Error("Missing billing workspace");
      }
      const resultUrl = (status: string) => {
        const url = new URL(returnUrl);
        url.searchParams.set("billing", status);
        return url.href;
      };
      const mode = plan.kind === "subscription" ? "subscription" : "payment";
      const session = await stripe.checkout.sessions.create(
        {
          customer,
          mode,
          line_items: [{ price: plan.price, quantity }],
          client_reference_id: key,
          success_url: resultUrl("success"),
          cancel_url: resultUrl("canceled"),
          automatic_tax: { enabled: config.automaticTax ?? true },
          allow_promotion_codes: true,
          customer_update: { address: "auto" },
          invoice_creation: mode === "payment" ? { enabled: true } : undefined,
        },
        { idempotencyKey: key },
      );
      if (!session.url) {
        throw Error("Expected Stripe redirect");
      }
      return { url: session.url, checkoutId: session.id };
    },
    async portal(customer, returnUrl) {
      return (await stripe.billingPortal.sessions.create({ customer, return_url: returnUrl })).url;
    },
    async debts(customer) {
      const overdue = new Set<string>();
      for await (const sub of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
        if (sub.status === "past_due" || sub.status === "unpaid") {
          overdue.add(sub.id);
        }
      }
      const debts: Debt[] = [];
      for await (const invoice of stripe.invoices.list({ customer, status: "open", limit: 100 })) {
        const sub = idOf(invoice.parent?.subscription_details?.subscription);
        if (
          !invoice.id ||
          idOf(invoice.customer) !== customer ||
          invoice.amount_remaining <= 0 ||
          !((invoice.due_date && invoice.due_date * 1000 < Date.now()) || (sub && overdue.has(sub)))
        ) {
          continue;
        }
        debts.push({
          id: invoice.id,
          amountMinor: invoice.amount_remaining,
          currency: invoice.currency.toUpperCase(),
          createdAt: fromEpochMilliseconds(invoice.created * 1000),
          url: invoice.hosted_invoice_url ?? null,
        });
      }
      return debts;
    },
    readPage: stripeReader(stripe),
  };
}

export const stripe: ProviderDefinition = {
  name: "Stripe",
  env: {},
  uniqueEmail: false,
  create: (config, env) =>
    stripeProvider(config, env("BILLING_API_KEY"), env("BILLING_WEBHOOK_SECRET")),
  planHistory: stripePlan,
};
