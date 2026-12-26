/**
 * @e2eScope Billing
 * @e2e SC-x4ws
 * @e2e UI-orgb — Show the billing tab only to the owner
 * @e2e UI-blnc — Say that payments are not configured, also after a failed load
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  EmptyState,
  ErrorState,
  Section,
  SkeletonParagraph,
  useAdminGraphql,
  useAdminNotifications,
  useOrganizationContext,
} from "zaytra/admin";
import {
  BillingOverviewDocument,
  StartBillingCheckoutDocument,
  OpenBillingPortalDocument,
  RefreshBillingDocument,
  BillingInvoiceDocument,
  type BillingInvoiceQuery,
  type BillingInvoiceQueryVariables,
  type BillingPendingCheckoutQuery,
  type BillingOverviewQuery,
  type BillingOverviewQueryVariables,
  type StartBillingCheckoutMutation,
  type StartBillingCheckoutMutationVariables,
  type OpenBillingPortalMutation,
  type OpenBillingPortalMutationVariables,
} from "./graphql/generated";
import { AccountPage } from "./account-page";
import { Debts, PendingCheckout, UnpaidUpgrade } from "./attention";
import { Notice } from "./notice";
import { usePlanChange } from "./plan-change";
import { PricingPage } from "./pricing-page";
import { CheckoutResultPage } from "./checkout-result-page";
import { forgetReturn, openCheckout, readReturn, type CheckoutSession } from "./checkout";
import { refusal, type Account } from "./model";
import { openProviderLink, type LinkRequest } from "./provider-link";

type PendingCheckout = NonNullable<BillingPendingCheckoutQuery["billingPendingCheckout"]>;

export default function BillingPage() {
  const { organizationId } = useOrganizationContext();
  return <OrganizationBilling key={organizationId} />;
}

function OrganizationBilling() {
  const { organizationId, orgName } = useOrganizationContext();
  const api = useAdminGraphql();
  const notice = useAdminNotifications();
  const [account, setAccount] = useState<Account | null>();
  const [result, setResult] = useState(() => readReturn(organizationId));
  const [pricing, showPricing] = useState(false);
  const [revision, reload] = useState(0);
  const [prices, reloadPrices] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const retries = useRef(new Map<string, string>());
  const mounted = useRef(true);
  const root = useRef<HTMLDivElement>(null);
  // Until this moment the page polls often, because a change is on its way from the provider.
  const expecting = useRef(0);
  const expectChange = useCallback(() => {
    expecting.current = Date.now() + 30_000;
    reload((n) => n + 1);
  }, []);
  const planChange = usePlanChange(account, expectChange);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (result) {
      return;
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let repeat = true;
      try {
        const response = await api.query<BillingOverviewQuery, BillingOverviewQueryVariables>(
          BillingOverviewDocument,
          {},
        );
        if (current) {
          repeat = !!response.billingAccount;
          setAccount(response.billingAccount ?? null);
          setError("");
        }
      } catch {
        if (current) {
          setError("Could not load billing for this organization.");
        }
      } finally {
        if (current && repeat) {
          timer = setTimeout(load, Date.now() < expecting.current ? 2000 : 15000);
        }
      }
    }
    void load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, revision, result]);

  const back = useCallback(() => {
    if (result) {
      forgetReturn(organizationId, result.requestId);
      expectChange();
    }
    setResult(null);
    showPricing(false);
    root.current?.focus();
  }, [organizationId, result, expectChange]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        notice.error(
          "Billing request failed",
          refusal(error)?.text ?? "Refresh the account before retrying.",
        );
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  async function checkout(price: string, expectedQuantity: number, billingEmail?: string) {
    if (!account) {
      return;
    }
    const requestId = retries.current.get(price) ?? crypto.randomUUID();
    retries.current.set(price, requestId);
    const { billingCheckout } = await api
      .mutate<StartBillingCheckoutMutation, StartBillingCheckoutMutationVariables>(
        StartBillingCheckoutDocument,
        {
          price,
          requestId,
          orgName,
          billingEmail,
          expectedQuantity,
        },
      )
      .catch((error: unknown) => {
        const code = refusal(error)?.code;
        if (code && code !== "BILLING_BUSY") {
          // The same request would be refused again, so the next press starts a new attempt.
          retries.current.delete(price);
          if (mounted.current) {
            reload((n) => n + 1);
            reloadPrices((n) => n + 1);
          }
        }
        throw error;
      });
    if (!mounted.current) {
      return;
    }
    await open(billingCheckout, account.provider, price, requestId);
    retries.current.delete(price);
  }

  function open(session: CheckoutSession, provider: string, price: string, requestId: string) {
    return openCheckout(session, provider, organizationId, price, requestId, (canceled) => {
      if (mounted.current) {
        setResult(canceled);
      }
    });
  }

  async function resume({ price, requestId, session }: PendingCheckout) {
    if (account) {
      await open(session, account.provider, price, requestId);
    }
  }

  const openLink = (link: LinkRequest) =>
    void run(() => openProviderLink(link, () => mounted.current));

  const portal = () =>
    openLink(async () => {
      const { billingPortal } = await api.mutate<
        OpenBillingPortalMutation,
        OpenBillingPortalMutationVariables
      >(OpenBillingPortalDocument, { orgName });
      return billingPortal.url;
    });

  const invoice = (purchaseId: string) =>
    openLink(async () => {
      const { billingInvoice } = await api.query<BillingInvoiceQuery, BillingInvoiceQueryVariables>(
        BillingInvoiceDocument,
        { purchaseId },
      );
      return billingInvoice;
    });

  async function refresh() {
    await api.mutate(RefreshBillingDocument, {});
    if (mounted.current) {
      expectChange();
      notice.info("Synchronization requested");
    }
  }

  // Changes after a synchronization and after an action of the owner.
  const synced = [account?.syncedAt, revision].join();
  if (account === null) {
    return <EmptyState title="Payments are not configured for this installation." />;
  }
  return (
    <div className="flex min-w-0 flex-col gap-4 outline-none" ref={root} tabIndex={-1}>
      {result ? (
        <CheckoutResultPage result={result} back={back} />
      ) : error ? (
        <ErrorState
          title={error}
          onRetry={() => reload((n) => n + 1)}
          testId="billing-load-error"
        />
      ) : !account ? (
        <Section>
          <div role="status" aria-label="Loading billing…">
            <SkeletonParagraph rows={5} />
          </div>
        </Section>
      ) : (
        <>
          {account.platform === "detached" && (
            <Notice variant="info">
              Local billing only. Platform limits and access are unchanged.
            </Notice>
          )}
          {account.overdue && (
            <Notice variant="warning">
              {account.graceEndsAt && Date.parse(account.graceEndsAt) > Date.now()
                ? "Payment overdue. Pay by " +
                  new Date(account.graceEndsAt).toLocaleDateString() +
                  " to keep the current plan."
                : "Payment overdue"}
            </Notice>
          )}
          <Debts account={account} revision={synced} busy={busy} open={openLink} />
          <PendingCheckout
            account={account}
            revision={synced}
            busy={busy}
            run={(action) => void run(action)}
            resume={resume}
          />
          <UnpaidUpgrade account={account} busy={busy} pay={invoice} />
          {account.needsReview && (
            <Notice variant="warning">
              {account.checkoutMismatch
                ? account.providerName +
                  " checkout customer mismatch. The affected payment needs review."
                : "A payment needs review"}
            </Notice>
          )}
          {account.awaitingDelivery && (
            <Notice variant="info">
              {account.platform === "detached"
                ? "An earlier platform command is paused. Local accounting continues."
                : "Waiting for platform confirmation"}
            </Notice>
          )}
          {pricing ? (
            <PricingPage
              account={account}
              busy={busy}
              refresh={prices}
              back={back}
              portal={portal}
              change={planChange.change}
              checkout={(price, quantity, email) =>
                void run(() => checkout(price, quantity, email))
              }
            />
          ) : (
            <AccountPage
              account={account}
              orgName={orgName}
              busy={busy}
              pricing={() => {
                showPricing(true);
                root.current?.focus();
              }}
              portal={portal}
              cancel={planChange.cancel}
              keep={planChange.keep}
              invoice={invoice}
              refresh={() => void run(refresh)}
            />
          )}
        </>
      )}
    </div>
  );
}
