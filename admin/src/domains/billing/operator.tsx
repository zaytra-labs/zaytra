import { gql } from "@apollo/client";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  RecordFields,
  Section,
  Text,
} from "zaytra/admin";
import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { useState, useEffect, useRef } from "react";
import { useAdminGraphql, useAdminNotifications } from "zaytra/admin";

type Account = {
  provider: string;
  connected: boolean;
  desiredProfile: string | null;
  pending: boolean;
  synchronized: boolean;
  overdue: boolean;
  review: string[];
  syncedAt: string | null;
};
const BILLING_OPERATOR_QUERY = gql`
  query BillingOperatorAccount {
    operatorBillingAccount {
      provider
      connected
      desiredProfile
      pending
      synchronized
      overdue
      review
      syncedAt
    }
  }
`;
const BILLING_SYNC_MUTATION = gql`
  mutation RequestBillingSync($commandKey: String!) {
    billingReconcile(commandKey: $commandKey)
  }
`;

type OperatorContext = { organizationId?: string; capabilities: readonly string[] };
export default function Operator({ context }: { context: OperatorContext }) {
  return context.organizationId && context.capabilities.includes("billing.accounts:read") ? (
    <Details key={context.organizationId} capabilities={context.capabilities} />
  ) : null;
}

function Details({ capabilities }: Pick<OperatorContext, "capabilities">) {
  const api = useAdminGraphql();
  const notice = useAdminNotifications();
  const [account, set] = useState<Account | null>();
  const [failed, fail] = useState(false);
  const [busy, request] = useState(false);
  const retry = useRef<string | null>(null);
  useEffect(() => {
    let current = true;
    const load = () =>
      api
        .query<{ operatorBillingAccount: Account | null }, Record<string, never>>(
          BILLING_OPERATOR_QUERY,
          {},
        )
        .then(
          (data) => {
            if (current) {
              set(data.operatorBillingAccount);
              fail(false);
            }
          },
          () => {
            if (current) {
              fail(true);
            }
          },
        );
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [api]);
  async function sync() {
    request(true);
    try {
      await api.mutate(BILLING_SYNC_MUTATION, {
        commandKey: (retry.current ??= crypto.randomUUID()),
      });
      retry.current = null;
      notice.success("Reconciliation requested");
    } catch {
      notice.error("Could not confirm the request. Retry to recover the result.");
    } finally {
      request(false);
    }
  }
  const title = "Billing account";
  if (failed) {
    return (
      <Section title={title}>
        <Text tone="danger" role="alert">
          Billing is unavailable
        </Text>
      </Section>
    );
  }
  if (account === undefined) {
    return <Section title={title} loading />;
  }
  if (!account?.connected) {
    return (
      <Section title={title}>
        <Text tone="secondary">No provider customer linked</Text>
      </Section>
    );
  }
  return (
    <Section
      title={title}
      description="Read from the billing provider for this organization."
      actions={
        capabilities.includes("billing.accounts:sync") && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={busy}
            onClick={() => void sync()}
          >
            <LuRefreshCw aria-hidden />
            Reconcile account
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {account.review.length > 0 && (
          <Alert variant="warning">
            <LuTriangleAlert aria-hidden />
            <AlertTitle>Needs review</AlertTitle>
            <AlertDescription>
              {account.review.map((reason) => (
                <p key={reason} className="m-0">
                  {reason}
                </p>
              ))}
            </AlertDescription>
          </Alert>
        )}
        <RecordFields
          items={[
            { label: "Provider", value: account.provider },
            { label: "Requested profile", value: account.desiredProfile ?? "Unmanaged" },
            {
              label: "Debt",
              value: (
                <Badge variant={account.overdue ? "error" : "success"}>
                  {account.overdue ? "Overdue" : "No recorded debt"}
                </Badge>
              ),
            },
            {
              label: "Synchronization",
              value: (
                <Badge
                  variant={account.pending ? "info" : account.synchronized ? "success" : "warning"}
                >
                  {account.pending
                    ? "Command pending"
                    : account.synchronized
                      ? "Policy installed"
                      : "Policy unconfirmed"}
                </Badge>
              ),
            },
            {
              label: "Last sync",
              value: account.syncedAt ? new Date(account.syncedAt).toLocaleString() : "Never",
            },
          ]}
        />
      </div>
    </Section>
  );
}
