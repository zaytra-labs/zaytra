import type { IncomingHttpHeaders } from "node:http";
import type { EnvSpec } from "@zaytra/service-framework";
import type {
  CheckoutStatus,
  Config,
  Debt,
  Delivery,
  Plan,
  Quote,
  Session,
  Snapshot,
} from "../domain.js";
import type { HistoryPage, HistoryRequest, SyncPlan } from "./history.js";

export type Attempt = { kind: "new" } | { kind: "recover" } | { kind: "linked"; id: string };
export type LiveSubscription = {
  id: string;
  status: Snapshot["subscriptions"][number]["status"];
  endsAt: string | null;
  cancelAtEnd: boolean;
  // A plan change waits for its payment. Replacing the items would cancel it.
  pendingUpdate: boolean;
  unpaidUpgrade?: Snapshot["subscriptions"][number]["unpaidUpgrade"];
  items: {
    id: string;
    price: string;
    quantity: number;
    currency: string;
    interval: string | null;
    frequency: number | null;
  }[];
};
// `changed` marks a new price. A provider may refuse to accept an archived current price again.
export type Units = { id: string; price: string; quantity: number; changed: boolean };
export type Repriced = { status: "APPLIED" | "PENDING" | "FAILED"; url: string | null };

export interface Subscriptions {
  // The provider refuses item updates this close to a renewal.
  readonly renewalLockMs: number;
  subscriptions(customer: string): Promise<LiveSubscription[]>;
  // "now" charges the prorated difference and applies only after it is paid.
  // "renewal" replaces the items without a charge or credit for the current period.
  reprice(
    subscription: string,
    items: Units[],
    timing: "now" | "renewal",
    key: string,
  ): Promise<Repriced>;
  cancelAtEnd(subscription: string, cancel: boolean): Promise<void>;
}
interface Payments extends Subscriptions {
  readonly webhookContentType: string;
  // Rejects a request that the provider has not signed.
  verify(body: Buffer, headers: IncomingHttpHeaders): Promise<Delivery>;
  customer(binding: string, email: string): Promise<string>;

  quote(plan: Plan): Promise<Quote | null>;
  checkoutStatus(customer: string, id: string, checkoutKey: string): Promise<CheckoutStatus>;
  // Null once the attempt can no longer be paid.
  resume(customer: string, id: string, checkoutKey: string): Promise<Session | null>;
  // False when the customer has already completed this attempt.
  expire(customer: string, id: string, checkoutKey: string): Promise<boolean>;
  debts(customer: string): Promise<Debt[]>;
  // Provider links expire, so request one when the owner opens the invoice.
  invoice(customer: string, id: string): Promise<string | null>;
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
    quantity?: number,
  ): Promise<Extract<Session, { url: string }>>;
};
export type EmbeddedProvider = Payments & {
  readonly checkoutMode: "embedded";
  checkout(
    customer: string,
    plan: Plan,
    key: string,
    attempt: Attempt,
    quantity?: number,
  ): Promise<Extract<Session, { clientToken: string }>>;
};
export type Provider = RedirectProvider | EmbeddedProvider;

/** All that Billing knows about a provider before it is configured. */
export interface ProviderDefinition {
  // Shown to the owner.
  readonly name: string;
  // Variables of this provider only. All providers use BILLING_API_KEY and BILLING_WEBHOOK_SECRET.
  readonly env: Readonly<Record<string, EnvSpec>>;
  // The provider keeps one customer per email address.
  readonly uniqueEmail: boolean;
  // `env` returns the value of a variable or fails when it is missing.
  create(config: Config, env: (name: string) => string): Provider;
  // Reads the purchases and refunds that the common sources of the history do not cover.
  planHistory(sync: SyncPlan): Promise<void>;
}
