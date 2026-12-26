/**
 * @e2eScope Billing
 * @e2e UI-blat — Continue an unfinished checkout, pay an overdue invoice or an unpaid upgrade
 */
import { useEffect, useState } from "react";
import { Button, useAdminGraphql } from "zaytra/admin";
import {
  BillingDebtsDocument,
  BillingPendingCheckoutDocument,
  type BillingDebtsQuery,
  type BillingDebtsQueryVariables,
  type BillingPendingCheckoutQuery,
  type BillingPendingCheckoutQueryVariables,
} from "./graphql/generated";
import { changeableSubscription, money, type Account } from "./model";
import { Notice } from "./notice";
import type { LinkRequest } from "./provider-link";

type Pending = NonNullable<BillingPendingCheckoutQuery["billingPendingCheckout"]>;
type Debt = BillingDebtsQuery["billingDebts"][number];
type Run = (action: () => Promise<void>) => void;

const RETRY = 30_000;

/**
 * Load an optional part of the page. The server asks the provider for it, so it is loaded again
 * only for another revision and not on each poll of the account.
 */
function useOptional<T>(load: () => Promise<T>, empty: T, enabled: boolean, revision: string) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    if (!enabled) {
      setValue(empty);
      return;
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const next = await load();
        if (current) {
          setValue(next);
        }
      } catch {
        // The rest of the account stays usable.
        if (current) {
          timer = setTimeout(update, RETRY);
        }
      }
    }
    void update();
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the revision decides when to load
  }, [enabled, revision]);
  return value;
}

export function PendingCheckout({
  account,
  revision,
  busy,
  run,
  resume,
}: {
  account: Account;
  revision: string;
  busy: boolean;
  run: Run;
  resume: (checkout: Pending) => Promise<void>;
}) {
  const api = useAdminGraphql();
  const load = async () =>
    (
      await api.query<BillingPendingCheckoutQuery, BillingPendingCheckoutQueryVariables>(
        BillingPendingCheckoutDocument,
        {},
      )
    ).billingPendingCheckout ?? null;
  const pending = useOptional<Pending | null>(load, null, account.connected, revision);
  if (!pending) {
    return null;
  }
  const label = account.plans.find((plan) => plan.price === pending.price)?.label ?? "a plan";
  return (
    <Notice
      variant="info"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => run(() => resume(pending))}
        >
          Continue checkout
        </Button>
      }
    >
      The checkout for {label} is not finished.
    </Notice>
  );
}

/** The provider keeps the current plan until the invoice of an upgrade is paid. */
export function UnpaidUpgrade({
  account,
  busy,
  pay,
}: {
  account: Account;
  busy: boolean;
  pay: (invoice: string) => void;
}) {
  const unpaid = changeableSubscription(account.subscriptions)?.unpaidUpgrade;
  if (!unpaid) {
    return null;
  }
  const label = account.plans.find((plan) => plan.price === unpaid.price)?.label ?? "The new plan";
  return (
    <Notice
      variant="warning"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => pay(unpaid.invoice)}
        >
          Pay invoice
        </Button>
      }
    >
      {label} starts once its invoice is paid. The current plan stays until then.
    </Notice>
  );
}

const none: readonly Debt[] = [];

export function Debts({
  account,
  revision,
  busy,
  open,
}: {
  account: Account;
  revision: string;
  busy: boolean;
  open: (link: LinkRequest) => void;
}) {
  const api = useAdminGraphql();
  const load = async () =>
    (await api.query<BillingDebtsQuery, BillingDebtsQueryVariables>(BillingDebtsDocument, {}))
      .billingDebts;
  const debts = useOptional<readonly Debt[]>(load, none, account.overdue, revision);
  return debts.map(({ id, amount, currency, createdAt }) => (
    <Notice
      key={id}
      variant="warning"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => open(async () => (await load()).find((debt) => debt.id === id)?.url)}
        >
          Pay invoice
        </Button>
      }
    >
      {money(amount, currency)} due since {new Date(createdAt).toLocaleDateString()}
    </Notice>
  ));
}
