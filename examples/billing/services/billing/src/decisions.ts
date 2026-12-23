import type { IAM, Operations } from "zaytra/broker";
import type {
  Account,
  Action,
  Charge,
  Customer,
  History,
  Notice,
  Prices,
  Summary,
} from "./contracts.js";

// PostgreSQL lifecycle facts retain microseconds. The two endpoints have different inclusivity.
export function instant(value: string) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw Error("Invalid provider or lifecycle instant");
  const fraction = (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6);
  return BigInt(ms) * 1000n + BigInt(fraction);
}

export function observe(
  previous: History,
  notices: Notice[],
  current: IAM.OrganizationState,
  email?: string,
) {
  const history = structuredClone(previous);
  const requests = (history.requests ??= {});
  const generations = new Set(history.generations);
  const holds = (history.holds ??= {});
  function hold(
    layer: Pick<IAM.OrganizationState["holds"][number], "source" | "active" | "generation">,
  ) {
    if ((holds[layer.source]?.generation ?? -1) < layer.generation)
      holds[layer.source] = { active: layer.active, generation: layer.generation };
  }
  function deletion(
    requestId: string,
    generation: number,
    cutoffAt: string,
    owner?: string | null,
  ) {
    const interval = (requests[requestId] ??= {});
    interval.cutoffAt = cutoffAt;
    interval.generation = generation;
    interval.owner ??= owner ?? undefined;
    if (interval.owner && interval.owner === history.lastOwner)
      interval.finalContact ??= history.lastContact;
    if (interval.owner && interval.owner === current.ownerUserId) interval.finalContact ??= email;
    generations.add(generation);
  }
  function snapshot(org: IAM.OrganizationState) {
    const pending = org.deletionRequest;
    if (pending)
      deletion(pending.requestId, org.lifecycleGeneration, pending.cutoffAt, org.ownerUserId);
    org.holds.forEach(hold);
  }
  for (const notice of notices) {
    if (notice.source === "scan") snapshot(notice.observed);
    if (notice.source !== "platform") continue;
    const event = notice.event;
    switch (event.eventType) {
      case "organization.deletionRequested": {
        const { requestId, lifecycleGeneration, cutoffAt, ownerUserId } = event.payload;
        deletion(requestId, lifecycleGeneration, cutoffAt, ownerUserId);
        break;
      }
      case "organization.restored": {
        const { requestId, lifecycleGeneration, restoredAt } = event.payload;
        (requests[requestId] ??= {}).restoredAt = restoredAt;
        generations.add(lifecycleGeneration);
        break;
      }
      case "organization.holdChanged":
        hold(event.payload);
        break;
      case "operations.entitlementsApplied":
        history.confirmed = [
          ...new Set([...(history.confirmed ?? []), event.payload.commandKey]),
        ].slice(-100);
        break;
      case "organization.purged":
        (requests[event.payload.requestId] ??= {}).purgedGeneration = event.payload.lifecycleGeneration;
        generations.add(event.payload.lifecycleGeneration);
        break;
    }
  }
  snapshot(current);
  history.generations = [...generations].sort((a, b) => a - b);
  if (current.ownerUserId && email) {
    history.lastOwner = current.ownerUserId;
    history.lastContact = email;
  }
  return history;
}

export function classify(charge: Charge, history: History, org: IAM.OrganizationState) {
  const time = instant(charge.chargedAt);
  let uncertain =
    (history.generations?.filter((n) => n <= org.lifecycleGeneration).length ?? 0) <
    org.lifecycleGeneration;
  for (const [id, interval] of Object.entries(history.requests ?? {})) {
    if (!interval.cutoffAt) {
      if (!interval.restoredAt || time < instant(interval.restoredAt)) uncertain = true;
      continue;
    }
    if (time < instant(interval.cutoffAt)) continue;
    if (interval.restoredAt) {
      if (time < instant(interval.restoredAt)) return "reverse";
    } else if (
      org.deletionRequest?.requestId === id ||
      (interval.generation !== undefined &&
        (interval.purgedGeneration === interval.generation + 1 ||
          (org.lifecycle === "PURGING" && interval.generation === org.lifecycleGeneration) ||
          (org.lifecycle === "PURGED" && interval.generation + 1 === org.lifecycleGeneration)))
    ) {
      return "reverse";
    } else uncertain = true; // An active snapshot alone cannot supply the restore timestamp.
  }
  return uncertain ? "review" : "valid";
}

export interface Inputs {
  account: Account;
  org: IAM.OrganizationState;
  policy: Operations.GetEntitlementStateResult;
  customer?: Customer;
  email?: string;
  prices: Prices;
  now: number;
}

export function decide({ account, org, policy, customer, email, prices, now }: Inputs): {
  action?: Action;
  summary: Summary;
} {
  const review: string[] = [];
  const profile = policy.profile;
  const summary: Summary = {
    profile: profile?.code ?? null,
    version: profile?.id ?? null,
    lifecycle: org.lifecycle,
    balanceMinor: 0,
    payoutMinor: 0,
    monthlyMinor: 0,
    status: customer?.state ?? "unlinked",
    review,
    paidThrough: null,
    subscriptions: customer?.subscriptions.length ?? 0,
    synchronized:
      !!profile?.active &&
      !profile.activationError &&
      policy.services.length > 0 &&
      policy.services.every(
        (s) => !s.lag && !s.error && !!s.effective && !s.unavailableKeys.length,
      ),
  };
  const propose = (action: Action) => ({ summary, action });
  const active = org.lifecycle === "ACTIVE";
  const terminal = ["CANCELLED", "PURGED"].includes(org.lifecycle);
  if (terminal) summary.synchronized = !customer || customer.state === "archived";
  if (!customer) {
    if (active && org.ownerUserId && email)
      return propose({
        kind: "customer",
        creationKey: account.creationKey,
        owner: org.ownerUserId,
        email,
      });
    if (active) review.push("VERIFIED_OWNER_REQUIRED");
    return { summary };
  }
  if (customer.state === "archived" && !terminal) {
    review.push("ARCHIVED_CUSTOMER");
    return { summary };
  }
  // Corrections are keyed by provider charge ID and leave other payments untouched.
  const paid: Charge[] = [];
  for (const charge of customer.charges) {
    if (charge.status === "credited" || charge.status === "refunded") continue;
    const outcome = classify(charge, account.history, org);
    if (outcome === "reverse") return propose({ kind: "adjust", chargeId: charge.id });
    if (outcome === "review") {
      review.push("RENEWAL:" + charge.id);
      continue;
    }
    if (charge.status === "due") summary.balanceMinor += charge.amountMinor;
    if (charge.status === "paid") summary.payoutMinor += charge.amountMinor;
    if (
      charge.status === "paid" &&
      Date.parse(charge.through) > now &&
      Date.parse(charge.chargedAt) <= now
    )
      paid.push(charge);
  }
  const status = terminal ? "archived" : active ? "active" : "frozen";
  if (customer.state !== status) return propose({ kind: "status", status });
  if (!active) return { summary };
  // Contact availability affects the provider mapping only. It cannot change
  // whether a settled invoice still justifies a billing hold.
  const uncertainRenewal = review.length > 0;
  if (!org.ownerUserId || !email) review.push("VERIFIED_OWNER_REQUIRED");
  else if (customer.ownerId !== org.ownerUserId || customer.email !== email)
    return propose({
      kind: "customer",
      creationKey: account.creationKey,
      owner: org.ownerUserId,
      email,
    });

  const subscriptions = customer.subscriptions.filter((s) => s.active);
  summary.monthlyMinor = subscriptions.reduce((sum, s) => sum + s.monthlyMinor, 0);
  const billing = org.holds.find((h) => h.source === "BILLING")?.active ?? false;
  const debt = summary.balanceMinor > 0;
  if (billing !== debt && (debt || (!uncertainRenewal && customer.charges.length > 0))) {
    return propose({
      kind: debt ? "iam.setHold" : "iam.clearHold",
      body: {
        organizationId: account.org,
        reason: debt ? "Outstanding invoice" : "All invoices settled",
      },
    });
  }

  // Connecting the adapter must not turn a technical assignment into an external subscription.
  if (!customer.subscriptions.length || uncertainRenewal) return { summary };
  const entitlement = paid.sort(
    (a, b) => Date.parse(b.through) - Date.parse(a.through) || a.id.localeCompare(b.id),
  )[0];
  const price = entitlement?.price;
  summary.paidThrough = entitlement?.through ?? null;
  const desired = entitlement
    ? price && prices[price]
    : ({ profileCode: "free" } as Prices[string]);
  if (!desired) {
    review.push("UNMAPPED_PRICE");
    return { summary };
  }
  if (!profile?.active || profile.scheduled.length) {
    review.push("ASSIGNMENT_REVIEW");
    return { summary };
  }
  const matches = desired.profileVersionId
    ? desired.profileVersionId === profile.id
    : desired.profileCode === profile.code;
  const overrides = desired.overrides ?? [];
  // Remove a previous paid gate when returning to the same technical profile. Leave
  // unrelated overrides with the operator and never overwrite a pending switch.
  const managed = new Set(
    Object.values(prices).flatMap((p) => (p.overrides ?? []).map((o) => o.key)),
  );
  const stale = profile.overrides.filter(
    (o) =>
      !o.expiresAt &&
      !o.projectId &&
      managed.has(o.key) &&
      !overrides.some((next) => next.key === o.key),
  );
  if (matches && stale.length && overrides.length) {
    review.push("ASSIGNMENT_REVIEW");
    return { summary };
  }
  const sameOverrides =
    !stale.length &&
    overrides.every((o) =>
      profile.overrides.some(
        (existing) =>
          existing.key === o.key &&
          existing.projectId === o.projectId &&
          existing.term.kind === o.term.kind &&
          existing.term.value === o.term.value &&
          existing.expiresAt === o.expiresAt,
      ),
    );
  if (!matches || !sameOverrides) {
    if (
      (!matches || !overrides.length) &&
      profile.overrides.some((o) => !o.expiresAt && (o.projectId || !managed.has(o.key)))
    ) {
      review.push("ASSIGNMENT_REVIEW");
      return { summary };
    }
    return propose({
      kind: "operations.applyEntitlements",
      body: {
        organizationId: account.org,
        externalRef: customer.id,
        ...(matches || desired.profileVersionId
          ? { profileVersionId: desired.profileVersionId ?? profile.id }
          : { profileCode: desired.profileCode }),
        reason: "Reconcile provider coverage",
        overrides,
        effectiveAt: "IMMEDIATE",
      },
    });
  }
  return { summary };
}
