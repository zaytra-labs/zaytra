/**
 * @e2eScope Billing
 * @e2e SC-x4ws
 * @e2e UI-orgb — Show the billing tab only to the owner
 * @e2e UI-blnc — Say that payments are not configured, also after a failed load
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LuInfo, LuTriangleAlert } from "react-icons/lu";
import {
  Alert,
  AlertTitle,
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
  type BillingOverviewQuery,
  type BillingOverviewQueryVariables,
  type StartBillingCheckoutMutation,
  type StartBillingCheckoutMutationVariables,
  type OpenBillingPortalMutation,
  type OpenBillingPortalMutationVariables,
} from "./graphql/generated";
import { AccountPage } from "./account-page";
import { PricingPage } from "./pricing-page";
import { CheckoutResultPage } from "./checkout-result-page";
import { forgetReturn, openCheckout, readReturn } from "./checkout";
import type { Account } from "./model";

function Notice({ variant, children }: { variant: "info" | "warning"; children: ReactNode }) {
  return (
    <Alert variant={variant} role={variant === "warning" ? "alert" : "status"}>
      {variant === "warning" ? <LuTriangleAlert /> : <LuInfo />}
      <AlertTitle>{children}</AlertTitle>
    </Alert>
  );
}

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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const retries = useRef(new Map<string, string>());
  const mounted = useRef(true);
  const root = useRef<HTMLDivElement>(null);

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
          timer = setTimeout(load, 15000);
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
    }
    setResult(null);
    showPricing(false);
    root.current?.focus();
  }, [organizationId, result]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch {
      if (mounted.current) {
        notice.error("Billing request failed", "Refresh the account before retrying.");
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  async function checkout(price: string, billingEmail?: string) {
    if (!account) {
      return;
    }
    const requestId = retries.current.get(price) ?? crypto.randomUUID();
    retries.current.set(price, requestId);
    const { billingCheckout } = await api.mutate<
      StartBillingCheckoutMutation,
      StartBillingCheckoutMutationVariables
    >(StartBillingCheckoutDocument, { price, requestId, orgName, billingEmail });
    if (!mounted.current) {
      return;
    }
    await openCheckout(
      billingCheckout,
      account.provider,
      organizationId,
      price,
      requestId,
      (canceled) => {
        if (mounted.current) {
          setResult(canceled);
        }
      },
    );
    retries.current.delete(price);
  }

  async function portal() {
    // Open synchronously so popup blockers do not swallow the provider portal after the mutation.
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
    }
    try {
      const { billingPortal } = await api.mutate<
        OpenBillingPortalMutation,
        OpenBillingPortalMutationVariables
      >(OpenBillingPortalDocument, { orgName });
      if (!mounted.current || !billingPortal.url) {
        throw Error("Portal unavailable");
      }
      if (tab) {
        tab.location.replace(billingPortal.url);
      } else {
        window.location.assign(billingPortal.url);
      }
    } catch (error) {
      tab?.close();
      throw error;
    }
  }

  async function refresh() {
    await api.mutate(RefreshBillingDocument, {});
    if (mounted.current) {
      reload((n) => n + 1);
      notice.info("Synchronization requested");
    }
  }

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
          {account.overdue && <Notice variant="warning">Payment overdue</Notice>}
          {account.needsReview && (
            <Notice variant="warning">
              {account.checkoutMismatch
                ? "Paddle checkout customer mismatch. The affected payment needs review."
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
              back={back}
              portal={() => void run(portal)}
              checkout={(price, email) => void run(() => checkout(price, email))}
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
              portal={() => void run(portal)}
              refresh={() => void run(refresh)}
            />
          )}
        </>
      )}
    </div>
  );
}
