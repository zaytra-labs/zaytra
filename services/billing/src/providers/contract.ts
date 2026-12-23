import type { Delivery, Plan, Session, Quote, CheckoutStatus, Debt } from "../domain.js";
import type { HistoryRequest, HistoryPage } from "./history.js";

export type Attempt = { kind: "new" } | { kind: "recover" } | { kind: "linked"; id: string };
interface Payments {
  readonly webhookContentType: string;
  verify(body: Buffer, signature: string): Promise<Delivery>;
  customer(binding: string, email: string): Promise<string>;

  quote(plan: Plan): Promise<Quote | null>;
  checkoutStatus(customer: string, id: string, checkoutKey: string): Promise<CheckoutStatus>;
  debts(customer: string): Promise<Debt[]>;
  portal(customer: string, returnUrl: string): Promise<string>;
  readPage(customer: string, request: HistoryRequest): Promise<HistoryPage>;
}

export type RedirectProvider = Payments & {
  readonly checkoutMode: "redirect";
  checkout(
    customer: string,
    plan: Plan,
    key: string,
    returnUrl: string,
  ): Promise<Extract<Session, { url: string }>>;
};
export type EmbeddedProvider = Payments & {
  readonly checkoutMode: "embedded";
  checkout(
    customer: string,
    plan: Plan,
    key: string,
    attempt: Attempt,
  ): Promise<Extract<Session, { transactionId: string }>>;
};
export type Provider = RedirectProvider | EmbeddedProvider;
