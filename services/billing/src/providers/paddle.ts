import { Environment, Paddle } from "@paddle/paddle-node-sdk";
import type { Config, Debt, Change } from "../domain.js";
import { paddleReader, checkoutReference } from "./paddle-sync.js";
import type { EmbeddedProvider } from "./contract.js";

export function paddleProvider(
  config: Config,
  apiKey: string,
  secret: string,
  clientToken: string,
  sdk?: Paddle,
): EmbeddedProvider {
  const sandbox = config.environment === "sandbox";
  if (!clientToken.startsWith(sandbox ? "test_" : "live_")) {
    throw Error("Paddle mode mismatch");
  }
  const paddle =
    sdk ??
    new Paddle(apiKey, { environment: sandbox ? Environment.sandbox : Environment.production });
  return {
    checkoutMode: "embedded",
    webhookContentType: "application/json",
    async verify(body, signature) {
      const e = await paddle.webhooks.unmarshal(body.toString("utf8"), secret, signature);
      const data = e.data;
      const customer = "customerId" in data ? data.customerId : null;
      const type = e.eventType;
      if (
        !customer ||
        !(
          type.startsWith("subscription.") ||
          type.startsWith("adjustment.") ||
          type === "transaction.completed" ||
          type === "transaction.past_due"
        )
      ) {
        return { status: 200, event: null };
      }
      const relatedId = "transactionId" in data ? data.transactionId : null;
      const transactionId = type.startsWith("transaction.") && "id" in data ? data.id : relatedId;
      let change: Change | undefined;
      if (typeof transactionId === "string") {
        change = { kind: "purchase", id: transactionId };
      } else if (type.startsWith("subscription.")) {
        change = { kind: "state" };
      }
      return {
        status: 200,
        event: {
          id: e.eventId,
          type,
          customer,
          ...(change ? { change } : {}),
          ...(typeof transactionId === "string" ? { transactionId } : {}),
          ...checkoutReference("customData" in data ? data.customData?.zaytraCheckout : null),
        },
      };
    },
    async customer(binding, email) {
      const [match] = await paddle.customers
        .list({ email: [email], status: ["active", "archived"], perPage: 1 })
        .next();
      if (match) {
        if (match.customData?.zaytraBinding !== binding || match.status !== "active") {
          throw Error("Paddle contact already in use or archived");
        }
        return match.id;
      }
      return (await paddle.customers.create({ email, customData: { zaytraBinding: binding } })).id;
    },
    async quote(plan) {
      const row = await paddle.prices.get(plan.price);
      if (row.status !== "active" || !!row.billingCycle !== (plan.kind === "subscription")) {
        return null;
      }
      return {
        amount: row.unitPrice.amount,
        currency: row.unitPrice.currencyCode,
        interval: row.billingCycle?.interval ?? null,
        frequency: row.billingCycle?.frequency ?? null,
      };
    },
    async checkoutStatus(customer, id, checkoutKey) {
      const tx = await paddle.transactions.get(id);
      if (tx.customerId !== customer || tx.customData?.zaytraCheckout !== checkoutKey) {
        throw Error("Unknown checkout");
      }
      if (tx.status === "canceled") {
        return "CANCELED";
      }
      return tx.status === "completed" ? "SUCCESS" : "PENDING";
    },
    async checkout(customerId, plan, key, attempt) {
      if (attempt.kind === "linked") {
        const tx = await paddle.transactions.get(attempt.id);
        if (
          tx.customerId !== customerId ||
          tx.customData?.zaytraCheckout !== key ||
          !["draft", "ready"].includes(tx.status)
        ) {
          throw Error("Invalid checkout attempt");
        }
        return { transactionId: tx.id, clientToken, sandbox };
      }
      if (attempt.kind === "recover") {
        for await (const tx of paddle.transactions.list({ customerId: [customerId] })) {
          if (tx.customData?.zaytraCheckout !== key) {
            continue;
          }
          if (tx.customerId !== customerId || !["draft", "ready"].includes(tx.status)) {
            throw Error("Checkout already closed");
          }
          return { transactionId: tx.id, clientToken, sandbox };
        }
        throw Error("Checkout creation is unconfirmed");
      }
      const session = await paddle.transactions.create({
        customerId,
        items: [{ priceId: plan.price, quantity: 1 }],
        customData: { userId: customerId, zaytraCheckout: key },
      });
      return { transactionId: session.id, clientToken, sandbox };
    },
    async portal(customer) {
      return (await paddle.customerPortalSessions.create(customer, [])).urls.general.overview;
    },
    async debts(customer) {
      const debts: Debt[] = [];
      for await (const tx of paddle.transactions.list({
        customerId: [customer],
        status: ["past_due"],
      })) {
        if (tx.customerId !== customer || tx.origin === "subscription_payment_method_change") {
          continue;
        }
        if (!tx.details?.totals) {
          throw Error("Incomplete Paddle debt");
        }
        const amountMinor = Number(tx.details.totals.balance);
        if (!amountMinor) {
          continue;
        }
        debts.push({
          id: tx.id,
          amountMinor,
          currency: tx.currencyCode,
          createdAt: tx.createdAt,
          url: tx.checkout?.url ?? null,
          ...checkoutReference(tx.customData?.zaytraCheckout),
        });
      }
      return debts;
    },
    readPage: paddleReader(paddle),
  };
}
