import { addMilliseconds, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { evaluate, freeProfile, key, type Config, type Snapshot } from "../domain.js";
import { decide, type Command, type Observation } from "../platform.js";
import { remember, complete, duringDeletion } from "../lifecycle.js";
import type { Account } from "../store.js";

export function canonical(value: unknown) {
  return JSON.stringify(value, (_field, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}

export function fingerprint(command: Command) {
  return key(command.name, canonical({ ...command.input, commandKey: undefined }));
}

export function ledgerContext(c: Config, account: Account, observed: Observation | null) {
  const history = remember(structuredClone(account.history), observed?.org);
  const uncertain = !!observed && !complete(history, observed.org);
  const digest = key(canonical([history.requests, uncertain, !!observed, c.plans]));
  return { history, uncertain, digest };
}

export function graceEnd(c: Config, since: string) {
  return addMilliseconds(since, (c.overdue?.graceDays ?? 0) * 24 * 60 * 60 * 1000);
}

export function reconcile(
  c: Config,
  account: Account,
  observed: Observation | null,
  snapshot: Snapshot,
  context: ReturnType<typeof ledgerContext>,
  mismatch: boolean,
  now = Date.now(),
) {
  const { history, uncertain } = context;
  const desired = evaluate(c, snapshot, account.purchase_reviews);
  if (uncertain) {
    desired.review.push("LIFECYCLE_INCOMPLETE");
  }
  const overdue = desired.hold;
  const overdueSince = overdue ? (account.overdue_since ?? fromEpochMilliseconds(now)) : null;
  if (overdueSince && c.overdue) {
    const expired = fromEpochMilliseconds(now) >= graceEnd(c, overdueSince);
    desired.hold = expired && c.overdue.action === "hold";
    if (expired && c.overdue.action === "free") {
      desired.selected = undefined;
      desired.profile = freeProfile(c);
    }
  }
  const invalid = new Set<string>();
  if (observed && !uncertain) {
    for (const p of snapshot.purchases) {
      if (!duringDeletion(history, p.createdAt)) {
        continue;
      }
      invalid.add(p.id);
      if (!desired.fullRefunds.includes(p.id)) {
        const reason = "DELETION_PAYMENT:" + p.id;
        desired.review.push(reason);
        desired.purchaseReviews[p.id] = { scope: "lifecycle", reasons: [reason] };
      }
    }
  }
  // A late deletion notice can invalidate a previously granted purchase.
  desired.grants = desired.grants.filter((g) => !uncertain && !invalid.has(g.purchase));
  desired.fullRefunds.push(...invalid);
  if (mismatch) {
    desired.review.push("customer-mismatch");
  }
  const revision = String(BigInt(account.revision) + 1n);
  let decision = decide(c, account.org, revision, desired, observed, account.managed);
  const rejected = !!decision && account.rejection?.fingerprint === fingerprint(decision.command);
  if (rejected && account.rejection) {
    desired.review.push(account.rejection.error);
    decision = null;
  }
  return { desired, revision, decision, rejected, overdue, overdueSince };
}
