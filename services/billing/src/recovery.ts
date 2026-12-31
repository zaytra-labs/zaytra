import { instant } from "@zaytra/drizzle-query";
import type { ServiceRuntime } from "@zaytra/service-framework";
import type { IAM } from "@zaytra/broker-contracts";
import { billing } from "./billing.js";
import { store } from "./context.js";
import { key } from "./domain.js";
import { complete, duringDeletion, remember } from "./lifecycle.js";

// Neither provider portal access nor an arbitrary purchase is a recovery payment.
// Bind one short-lived handoff to the oldest payable obligation and its current hold.
export async function outstanding(runtime: ServiceRuntime, org: string, owner: string) {
  const b = billing(runtime);
  if (!b.platform) {
    throw Error("FORBIDDEN");
  }
  const repo = store(runtime);
  const account = await repo.account(org);
  if (!account?.customer || account.review.length) {
    throw Error("FORBIDDEN");
  }
  const debts = await b.provider.debts(account.customer);
  const { items } = await runtime.broker.call<IAM.ListOrganizationStatesResult>(
    "iam.listOrganizationStates",
    { organizationId: org },
  );
  const state = items[0];
  const hold = state?.holds.find((h) => h.active && h.source === "BILLING");
  if (
    !state ||
    state.organizationId !== org ||
    state.ownerUserId !== owner ||
    state.lifecycle !== "ACTIVE" ||
    state.deletionRequest ||
    !hold ||
    state.holds.some((h) => h.active && h.source === "OPERATOR")
  ) {
    throw Error("FORBIDDEN");
  }
  const history = remember(account.history, state);
  if (!complete(history, state)) {
    throw Error("Incomplete billing history");
  }
  const debt = debts.sort(
    (a, b) => instant(a.createdAt).localeCompare(instant(b.createdAt)) || a.id.localeCompare(b.id),
  )[0];
  if (
    !debt ||
    !Number.isSafeInteger(debt.amountMinor) ||
    debt.amountMinor <= 0 ||
    duringDeletion(history, debt.createdAt) ||
    (b.provider.checkoutMode === "embedded" &&
      !(await repo.checkouts.matches(account.customer, debt.id, debt.checkoutKey)))
  ) {
    throw Error("No payable invoice");
  }
  const digest = key(
    account.customer,
    debt.id,
    debt.currency,
    String(debt.amountMinor),
    String(hold.generation),
    String(state.lifecycleGeneration),
  );
  return { debt, digest };
}

export async function redeem(runtime: ServiceRuntime, token: string) {
  const ticket = await store(runtime).redeem(token);
  if (!ticket) {
    throw Error("FORBIDDEN");
  }
  const { debt, digest } = await outstanding(runtime, ticket.org, ticket.owner_id);
  if (digest !== ticket.debt_hash || !debt.url) {
    throw Error("FORBIDDEN");
  }
  const url = new URL(debt.url);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw Error("Invalid payment URL");
  }
  return url.href;
}
