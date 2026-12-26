/**
 * @e2eScope Billing
 * @e2e UI-blac — Show the plan, the credits, the payments and what needs attention
 * @e2e UI-blch — Cancel the subscription, keep the plan and open an invoice
 */
import type { ReactNode } from "react";
import { LuExternalLink, LuRefreshCw } from "react-icons/lu";
import { Badge, Button, DataTable, RecordFields, Section, Text } from "zaytra/admin";
import {
  canManage,
  changeableSubscription,
  hasActiveSubscription,
  money,
  planOf,
  subscriptionMessage,
  type Account,
} from "./model";

/** Value of a field with the action that changes it. */
function Field({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">{children}</div>
      {action}
    </div>
  );
}

export function AccountPage({
  account,
  orgName,
  pricing,
  portal,
  cancel,
  keep,
  invoice,
  refresh,
  busy,
}: {
  account: Account;
  orgName: string;
  pricing: () => void;
  portal: () => void;
  cancel: () => void;
  keep: () => void;
  invoice: (purchaseId: string) => void;
  refresh: () => void;
  busy: boolean;
}) {
  const active = hasActiveSubscription(account.subscriptions);
  const current = changeableSubscription(account.subscriptions);
  const canBuyCredits =
    !active && account.plans.some((p) => p.kind === "credits" && p.availableForCheckout);
  return (
    <div className="flex flex-col gap-6">
      <Section
        title="Account Information"
        actions={account.sandbox ? <Badge variant="muted">Sandbox</Badge> : null}
      >
        <RecordFields
          items={[
            ...(account.email ? [{ label: "Email address", value: account.email }] : []),
            ...(account.ownerName ? [{ label: "Name", value: account.ownerName }] : []),
            { label: "Organization", value: orgName },
            {
              label: "Your Plan",
              value: (
                <Field
                  action={
                    account.connected ? (
                      <div className="flex flex-wrap gap-2">
                        {current?.scheduled?.canKeep && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={keep}
                          >
                            Keep current plan
                          </Button>
                        )}
                        {current && !current.scheduled && !current.unpaidUpgrade && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={pricing}
                            >
                              Change plan
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={cancel}
                            >
                              Cancel subscription
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={portal}
                        >
                          <LuExternalLink aria-hidden />
                          Manage Payment Details
                        </Button>
                      </div>
                    ) : null
                  }
                >
                  {!canManage(account.subscriptions) && <div>Free Plan</div>}
                  {account.subscriptions.map((sub) => (
                    <div key={sub.id} data-status={sub.status}>
                      {subscriptionMessage(account, sub)}
                      {planOf(account, sub)?.perSeat && (
                        <Text tone="secondary" className="block">
                          {sub.quantity} paid {sub.quantity === 1 ? "seat" : "seats"}
                        </Text>
                      )}
                    </div>
                  ))}
                </Field>
              ),
            },
            {
              label: "Credits",
              value: (
                <Field
                  action={
                    canBuyCredits ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={pricing}
                      >
                        Buy More Credits
                      </Button>
                    ) : null
                  }
                >
                  <span data-testid="credit-balance">{account.credits} credits</span>
                </Field>
              ),
            },
            {
              label: "Billing provider",
              value: (
                <Field
                  action={
                    // "Change plan" already leads there.
                    (!current || current.scheduled || current.unpaidUpgrade) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={pricing}
                      >
                        View pricing
                      </Button>
                    )
                  }
                >
                  {account.providerName}
                </Field>
              ),
            },
          ]}
        />
      </Section>
      {account.connected && (
        <Section
          variant="plain"
          title="Payment history"
          actions={
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={refresh}>
              <LuRefreshCw aria-hidden />
              Refresh
            </Button>
          }
        >
          <DataTable
            label="Payment history"
            rows={account.purchases}
            rowKey={(purchase) => purchase.id}
            empty="No payments yet."
            columns={[
              {
                key: "payment",
                label: "Payment",
                render: (purchase) => <span className="font-mono">{purchase.id}</span>,
              },
              {
                key: "paid",
                label: "Paid",
                render: (purchase) =>
                  purchase.paidAt
                    ? new Date(purchase.paidAt).toLocaleDateString()
                    : "No capture time",
              },
              {
                key: "amount",
                label: "Amount",
                align: "end",
                className: "tabular-nums",
                render: (purchase) => money(purchase.amount, purchase.currency),
              },
              {
                key: "refunded",
                label: "Refunded",
                align: "end",
                className: "tabular-nums",
                render: (purchase) => money(purchase.refunded, purchase.currency),
              },
              {
                key: "invoice",
                label: "Invoice",
                align: "end",
                render: (purchase) => (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={"Open invoice " + purchase.id}
                    onClick={() => invoice(purchase.id)}
                  >
                    <LuExternalLink aria-hidden />
                    Open
                  </Button>
                ),
              },
            ]}
          />
          {account.syncedAt && (
            <Text tone="secondary" className="mt-3 block">
              Last sync {new Date(account.syncedAt).toLocaleString()}
            </Text>
          )}
        </Section>
      )}
    </div>
  );
}
