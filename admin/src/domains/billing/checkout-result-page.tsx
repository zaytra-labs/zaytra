/**
 * @e2eScope Billing
 * @e2e UI-blrs — Show the confirmed result of a checkout and lead to the account
 */
import { useEffect, useRef, useState } from "react";
import { LuCircleCheck, LuCircleX, LuClock } from "react-icons/lu";
import { Button, Section, Spinner, Text, Title, useAdminGraphql } from "zaytra/admin";
import {
  BillingCheckoutResultDocument,
  RefreshBillingDocument,
  type BillingCheckoutResultQuery,
  type BillingCheckoutResultQueryVariables,
} from "./graphql/generated";
import type { CheckoutReturn } from "./checkout";

const delay = 4000;

export function CheckoutResultPage({ result, back }: { result: CheckoutReturn; back: () => void }) {
  const api = useAdminGraphql();
  const [status, set] = useState<"checking" | "success" | "canceled" | "pending" | "failed">(
    result.status === "canceled" ? "canceled" : "checking",
  );
  const requested = useRef(false);
  useEffect(() => {
    if (result.status === "canceled") {
      return;
    }
    let current = true;
    const timeout = setTimeout(() => {
      if (current) {
        set("pending");
      }
    }, 8000);
    const { checkoutId, price, requestId } = result;
    void api
      .query<BillingCheckoutResultQuery, BillingCheckoutResultQueryVariables>(
        BillingCheckoutResultDocument,
        { checkoutId, price, requestId },
      )
      .then(({ billingCheckoutResult }) => {
        if (!current) {
          return;
        }
        clearTimeout(timeout);
        set(
          billingCheckoutResult === "SUCCESS"
            ? "success"
            : billingCheckoutResult === "CANCELED"
              ? "canceled"
              : billingCheckoutResult === "FAILED"
                ? "failed"
                : "pending",
        );
        if (billingCheckoutResult !== "CANCELED" && !requested.current) {
          requested.current = true;
          void api.mutate(RefreshBillingDocument, {}).catch(() => {
            // The webhook and periodic sweep can still complete reconciliation.
          });
        }
      })
      .catch(() => {
        clearTimeout(timeout);
        if (current) {
          set("pending");
        }
      });
    return () => {
      current = false;
      clearTimeout(timeout);
    };
  }, [api, result]);

  useEffect(() => {
    if (status === "checking") {
      return;
    }
    const timer = setTimeout(back, delay);
    return () => clearTimeout(timer);
  }, [status, back]);
  return (
    <Section>
      <div className="flex flex-col items-center gap-4 py-6 text-center" role="status">
        {
          {
            checking: <Spinner className="size-8 text-muted-foreground" />,
            success: <LuCircleCheck aria-hidden className="size-8 text-success" />,
            canceled: <LuCircleX aria-hidden className="size-8 text-muted-foreground" />,
            pending: <LuClock aria-hidden className="size-8 text-muted-foreground" />,
            failed: <LuCircleX aria-hidden className="size-8 text-destructive" />,
          }[status]
        }
        <Title level={2}>
          {
            {
              checking: "Confirming your payment…",
              success: "Payment successful",
              canceled: "Payment canceled",
              pending: "Payment confirmation pending",
              failed: "Payment failed",
            }[status]
          }
        </Title>
        {status === "pending" && <Text>Check your account before retrying payment.</Text>}
        {status !== "checking" && (
          <Text tone="secondary">You will be redirected to your account page in 4 seconds…</Text>
        )}
        <Button type="button" variant="outline" onClick={back}>
          Return to account
        </Button>
      </div>
    </Section>
  );
}
