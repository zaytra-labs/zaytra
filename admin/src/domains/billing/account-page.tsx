/**
 * @e2eScope Billing
 * @e2e UI-blac — Show the plan, the credits, the payments and what needs attention
 */
import type { ReactNode } from "react";
import { LuExternalLink, LuRefreshCw } from "react-icons/lu";
import { Badge, Button, DataTable, RecordFields, Section, Text } from "zaytra/admin";
import {
  canManage,
  hasActiveSubscription,
  money,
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
  refresh,
  busy,
}: {
  account: Account;
  orgName: string;
  pricing: () => void;
  portal: () => void;
  refresh: () => void;
  busy: boolean;
}) {
  const active = hasActiveSubscription(account.subscriptions);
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
                    ) : null
                  }
                >
                  {!canManage(account.subscriptions) && <div>Free Plan</div>}
                  {account.subscriptions.map((sub) => (
                    <div key={sub.id} data-status={sub.status}>
                      {subscriptionMessage(account, sub)}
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
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={pricing}
                    >
                      View pricing
                    </Button>
                  }
                >
                  {account.provider === "stripe" ? "Stripe" : "Paddle"}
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
