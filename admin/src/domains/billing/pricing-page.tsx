/**
 * @e2eScope Billing
 * @e2e UI-blpr — Require a price and a billing email before a purchase
 */
import { useEffect, useState } from "react";
import { LuArrowLeft, LuCircleCheck, LuTriangleAlert } from "react-icons/lu";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  cn,
  EmptyState,
  FieldLabel,
  Input,
  Text,
  Title,
  useAdminGraphql,
} from "zaytra/admin";
import {
  BillingPricingDocument,
  type BillingPricingQuery,
  type BillingPricingQueryVariables,
} from "./graphql/generated";
import { canManage, money, period, type Account, type Offer } from "./model";

const styles = {
  root: "flex flex-col gap-6",
  back: "self-start text-muted-foreground",
  contact: "flex max-w-md flex-col gap-2",
  grid: "grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3",
  plan: "flex flex-col gap-6 rounded-xl border border-border bg-card p-6 shadow-xs",
  planFeatured: "border-primary ring-1 ring-primary",
  planContent: "flex flex-1 flex-col gap-4 wrap-anywhere",
  price: "flex flex-wrap items-baseline gap-1",
  amount: "text-3xl font-bold tracking-tight tabular-nums",
  features: "m-0 flex list-none flex-col gap-2 p-0 text-sm text-muted-foreground",
  feature: "flex items-start gap-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:flex-none",
};

export function PricingPage({
  account,
  busy,
  checkout,
  portal,
  back,
}: {
  account: Account;
  busy: boolean;
  checkout: (price: string, billingEmail?: string) => void;
  portal: () => void;
  back: () => void;
}) {
  const api = useAdminGraphql();
  const [offers, setOffers] = useState<readonly Offer[]>();
  const [revision, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setFailed(false);
    setOffers(undefined);
    void api
      .query<BillingPricingQuery, BillingPricingQueryVariables>(BillingPricingDocument, {})
      .then(({ billingPricing }) => {
        if (current) {
          setOffers(billingPricing);
        }
      })
      .catch(() => {
        if (current) {
          setFailed(true);
        }
      });
    return () => {
      current = false;
    };
  }, [api, revision]);

  const manage = canManage(account.subscriptions);
  const cards = offers?.flatMap((offer) => {
    const plan = account.plans.find((p) => p.price === offer.price && p.availableForCheckout);
    return plan ? [{ ...offer, label: plan.label }] : [];
  });
  const [email, setEmail] = useState(account.email ?? "");
  const unavailable = failed || cards?.some((p) => !p.quote);
  return (
    <section className={styles.root}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={styles.back}
        disabled={busy}
        onClick={back}
      >
        <LuArrowLeft aria-hidden />
        Account
      </Button>
      <div className="flex flex-col gap-1">
        <Title level={2}>Pick your pricing</Title>
        <Text tone="secondary">
          {account.sandbox
            ? "Sandbox · Use your payment provider’s test payment details."
            : "Choose a plan for your organization. Your final total will be shown at checkout."}
        </Text>
      </div>
      {!account.connected && (
        <div className={styles.contact}>
          <FieldLabel htmlFor="billing-contact-email" required>
            Billing email
          </FieldLabel>
          <Input
            id="billing-contact-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
          />
          <Text tone="secondary">
            {account.provider === "paddle"
              ? "Use a different billing email for each organization."
              : "Receipts will go to this organization's billing contact."}
          </Text>
        </div>
      )}
      {unavailable && (
        <Alert variant="warning">
          <LuTriangleAlert />
          <AlertTitle>Some prices are unavailable.</AlertTitle>
          <AlertAction>
            <Button type="button" variant="outline" size="sm" onClick={() => retry((n) => n + 1)}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}
      {!cards && !failed && (
        <Text tone="secondary" role="status">
          Loading prices…
        </Text>
      )}
      {cards?.length === 0 && <EmptyState title="No plans are available for purchase." />}
      {!!cards?.length && (
        <div className="@container">
          <div className={styles.grid}>
            {cards.map(({ price, label, quote, description, features, featured }) => (
              <article
                key={price}
                className={cn(styles.plan, featured && styles.planFeatured)}
                data-featured={featured}
                aria-label={label}
              >
                <div className={styles.planContent}>
                  <Title level={3}>{label}</Title>
                  {description && <Text tone="secondary">{description}</Text>}
                  <p className={styles.price}>
                    {quote ? (
                      <>
                        <strong className={styles.amount}>
                          {money(quote.amount, quote.currency)}
                        </strong>
                        <Text tone="secondary">{period(quote)}</Text>
                      </>
                    ) : (
                      "Price unavailable"
                    )}
                  </p>
                  <ul className={styles.features}>
                    {features.map((feature, index) => (
                      <li key={index} className={styles.feature}>
                        <LuCircleCheck aria-hidden />
                        {feature}
                      </li>
                    ))}
                  </ul>
                </div>
                <Button
                  type="button"
                  variant={featured ? "default" : "outline"}
                  disabled={
                    busy ||
                    (!manage &&
                      (!quote ||
                        (!account.connected && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))))
                  }
                  onClick={() =>
                    manage
                      ? portal()
                      : checkout(price, account.connected ? undefined : email.trim())
                  }
                >
                  {manage ? "Manage Subscription" : "Buy plan"}
                </Button>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
