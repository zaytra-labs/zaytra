/**
 * @e2eScope Profile
 * @e2e SC-f2zs
 * @e2e UI-pf2a — Enable two-factor authentication with a key and a code, and disable it with the password
 * @e2e UI-pf2e — Keep two-factor authentication unchanged after a wrong password or code
 */
"use client";

import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { FormattedMessage } from "react-intl";
import { LuCircleCheck, LuShield } from "react-icons/lu";
import { Badge, Button, FieldLabel, InfoNote, Input, PasswordInput, Text } from "zaytra/admin";
import { asAuthError, pageSession } from "@/domains/auth/client";
import { AuthIssue, useRetryDelay } from "@/domains/auth/components/auth-issue";
import type { AccountActions, AuthError } from "@/domains/auth/protocol";

export function TwoFactorSettings({ enabled }: { enabled: boolean }) {
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<AccountActions["two-factor/enable"]["result"]>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError>();
  const seconds = useRetryDelay(error);

  function cancel() {
    setPassword("");
    setCode("");
    setSetup(undefined);
    setError(undefined);
    setEditing(false);
  }

  async function submit() {
    if (busy || seconds) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (setup) {
        await pageSession.account("two-factor/confirm", { code });
      } else if (enabled) {
        await pageSession.account("two-factor/disable", { password });
      } else {
        setSetup(await pageSession.account("two-factor/enable", { password }));
      }
    } catch (issue) {
      setError(asAuthError(issue));
    } finally {
      setPassword("");
      setCode("");
      setBusy(false);
    }
  }

  const action = enabled ? (
    <FormattedMessage id="admin.profile.factor.disable" />
  ) : (
    <FormattedMessage id="admin.profile.page.profilePage.enable2fa" />
  );
  if (!editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        {enabled ? (
          <Badge variant="success">
            <LuCircleCheck />
            <FormattedMessage id="admin.profile.factor.enabled" />
          </Badge>
        ) : (
          <div className="flex min-w-0 flex-col">
            <Text>
              <FormattedMessage id="admin.profile.page.profilePage.notEnabled" />
            </Text>
            <Text tone="secondary">
              <FormattedMessage id="admin.profile.page.profilePage.addAnExtraLayerOfSecurityToYourAccount" />
            </Text>
          </div>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
          <LuShield aria-hidden />
          {action}
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex max-w-140 flex-col gap-4 rounded-xl border border-border bg-card p-6 shadow-xs"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {setup ? (
        <>
          <p>
            <FormattedMessage id="admin.profile.factor.scan" />
          </p>
          {/* A light background in both themes: scanners need dark modules on white. */}
          <QRCodeSVG
            value={setup.totpURI}
            size={192}
            marginSize={3}
            className="rounded-lg border border-border bg-white"
          />
          <code className="w-fit max-w-full rounded-md bg-muted px-2 py-1 font-mono text-sm break-all select-all">
            {URL.canParse(setup.totpURI) && new URL(setup.totpURI).searchParams.get("secret")}
          </code>
          <p>
            <FormattedMessage id="admin.profile.factor.save" />
          </p>
          <pre className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-muted p-3 font-mono text-sm select-all">
            {setup.backupCodes.map((backupCode) => (
              <span key={backupCode}>{backupCode + "\n"}</span>
            ))}
          </pre>
          <div className="flex flex-col gap-2">
            <FieldLabel htmlFor="confirm-factor">
              <FormattedMessage id="admin.auth.factor.totp" />
            </FieldLabel>
            <Input
              id="confirm-factor"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor="factor-password">
            <FormattedMessage id="admin.profile.factor.password" />
          </FieldLabel>
          <PasswordInput
            id="factor-password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <InfoNote className="mt-2">
            <FormattedMessage id="admin.profile.factor.logout" />
          </InfoNote>
        </div>
      )}
      {error && <AuthIssue issue={error} seconds={seconds} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
          <FormattedMessage id="admin.core.confirm.cancel" />
        </Button>
        <Button
          type="submit"
          loading={busy}
          disabled={!!seconds || (setup ? !/^[0-9]{6}$/u.test(code) : !password)}
        >
          {setup ? <FormattedMessage id="admin.profile.factor.confirm" /> : action}
        </Button>
      </div>
    </form>
  );
}
