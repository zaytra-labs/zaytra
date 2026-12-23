/**
 * @e2eScope Billing
 * @e2e UI-blop — Show the debt of an organization to an owner without access
 */
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { pageSession } from "@/domains/auth/client";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { getAdminRuntimeConfig } from "@/runtime-config/client";
import { LuTriangleAlert } from "react-icons/lu";
import { Button, Alert, AlertTitle, AlertDescription } from "zaytra/admin";

type Entry = { id: string; name: string };
type Balance = { currency: string; amountMinor: number };

class AccessDenied extends Error {}

async function recovery<T>(input: object, signal: AbortSignal, expired?: string): Promise<T> {
  const { accessToken } = await pageSession.authorize(signal, expired);
  const response = await fetch(getAdminRuntimeConfig().graphql.endpoint, {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: {
      "content-type": "application/json",
      "x-zaytra-owner-recovery": "1",
      authorization: "Bearer " + accessToken,
    },
    body: JSON.stringify(input),
  });
  signal.throwIfAborted();
  if (response.status === 401 && !expired) {
    const body = await response.json().catch(() => null);
    if (body?.errors?.[0]?.extensions?.code === "TOKEN_EXPIRED") {
      return recovery<T>(input, signal, accessToken);
    }
  }
  if (response.status === 401 || response.status === 403) {
    throw new AccessDenied();
  }
  if (!response.ok) {
    throw Error("Recovery temporarily unavailable");
  }
  return response.json();
}

export function OwnerRecovery() {
  const [entries, show] = useState<Entry[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, pageSession.signal]);
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      show([]);
      if (document.visibilityState === "hidden") {
        return;
      }
      const result = await recovery<{ organizations: Entry[] }>(
        { operation: "list" },
        signal,
      ).catch(() => null);
      if (current === version && !signal.aborted) {
        show(result?.organizations ?? []);
      }
    };
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const close = useCallback(
    (id: string) => show((rows) => rows.filter((row) => row.id !== id)),
    [],
  );
  return entries.map((entry) => <PaymentOnly key={entry.id} entry={entry} close={close} />);
}

function PaymentOnly({ entry, close }: { entry: Entry; close: (id: string) => void }) {
  const [balance, setBalance] = useState<Balance>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<AbortController | null>(null);
  const keyFor = useCommandKeys();
  const intl = useIntl();
  useEffect(() => () => current.current?.abort(), []);
  async function open() {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const signal = AbortSignal.any([controller.signal, pageSession.signal]);
    const organizationId = entry.id;
    setBusy(true);
    setFailed(false);
    try {
      if (!balance) {
        const result = await recovery<Balance>({ operation: "balance", organizationId }, signal);
        if (!signal.aborted) {
          setBalance(result);
        }
        return;
      }
      const key = keyFor({ organizationId, balance });
      const session = await recovery<{ purpose: "payment"; url: string }>(
        {
          operation: "payment",
          organizationId,
          commandKey: key.commandKey,
        },
        signal,
      );
      if (!signal.aborted && session.purpose === "payment") {
        key.settle();
        location.assign(session.url);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      if (error instanceof AccessDenied) {
        close(entry.id);
      } else {
        setFailed(true);
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
      }
    }
  }
  const format =
    balance &&
    new Intl.NumberFormat(intl.locale, { style: "currency", currency: balance.currency });
  return (
    <Alert variant="warning">
      <LuTriangleAlert />
      <AlertTitle>{entry.name}</AlertTitle>
      <AlertDescription>
        <div className="inline-flex items-center gap-2 flex-wrap">
          {balance && format && (
            <strong>
              <FormattedMessage
                id="admin.workspace.recovery.due"
                values={{
                  amount: format.format(
                    balance.amountMinor /
                      10 ** (format.resolvedOptions().maximumFractionDigits ?? 2),
                  ),
                }}
              />
            </strong>
          )}
          {failed && (
            <span role="alert">
              <FormattedMessage id="admin.workspace.recovery.retry" />
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            type="button"
            loading={busy}
            onClick={() => void open()}
            disabled={balance?.amountMinor === 0}
          >
            {balance ? (
              <FormattedMessage id="admin.workspace.recovery.pay" />
            ) : (
              <FormattedMessage id="admin.workspace.recovery.open" />
            )}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
